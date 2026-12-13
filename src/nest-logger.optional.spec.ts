import 'reflect-metadata';
import { Controller, Post, Body, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { metrics, TraceFlags } from '@opentelemetry/api';
import type { LoggerProvider } from '@opentelemetry/api-logs';
import { getQueueToken } from '@nestjs/bullmq';
import {
  ApiLogRecordFactory, API_LOG_QUEUE, CoreLogger, RequestLogger, NestInfraLoggerModule,
  NestInfraTelemetry, NestInfraApplicationLogger, createRequestLogPlugin, ElasticsearchLogConnection,
  requestContext, maskLogBody, snapshotBody, sanitizeUrl, type ApiLogRecord,
} from './index';

const event = {requestId:'test-1',kind:'REST' as const,method:'POST',url:'/v1?token=hidden',durationMs:10,timestamp:new Date().toISOString(),requestBody:{password:'raw-secret'},responseBody:{ok:true}};
const core = {requestId:'core-1',method:'POST',url:'/core',coreModule:'payment',operationType:'query' as const,durationMs:3,timestamp:new Date().toISOString()};
const requestEvent = {requestId:'req-1',method:'GET',url:'/v1',requestType:'REST' as const,durationMs:2,timestamp:new Date().toISOString()};
const defaults = {serviceName:'example-app',environment:'test'};

describe('Optional logging features', () => {
  it('disabled features create no queue, ES client, logging interceptor or HTTP sender', async () => {
    const config=NestInfraLoggerModule.forRoot({...defaults,requestLogger:{enabled:false},applicationLogger:{enabled:false},fluentBit:{enabled:false},elasticsearch:{enabled:false},telemetry:{enabled:false},transport:{type:'bullmq'}});
    expect(config.imports).toEqual([]);
    const mod=await Test.createTestingModule({imports:[config]}).compile();
    try {
      expect(() => mod.get(getQueueToken(API_LOG_QUEUE))).toThrow();
      expect(mod.get(ElasticsearchLogConnection).client).toBeNull();
      const logger=mod.get(RequestLogger);
      expect(logger.isEnabled('REST')).toBe(false);
      expect(logger.isEnabled('GRAPH')).toBe(false);
      expect(logger.capturesRequestBody).toBe(false);
      const spy=vi.spyOn(mod.get(ApiLogRecordFactory),'build');
      logger.log(requestEvent,null);
      mod.get(CoreLogger).log(core);
      expect(spy).not.toHaveBeenCalled();
      expect(await createRequestLogPlugin(logger).requestDidStart!({request:{}} as never)).toBeUndefined();
    } finally {await mod.close()}
  });

  it('allows independent request and response capture; defaults to no identity enrichment', async () => {
    const mod=await Test.createTestingModule({imports:[NestInfraLoggerModule.forRoot({...defaults,requestLogger:{enabled:true,rest:true,responseBody:true}})]}).compile();
    try {
      const record=mod.get(ApiLogRecordFactory).build(event,{correlationId:'corr',client:{ip:'127.0.0.1',forwardedFor:null,userAgent:null},auth:null,platform:null});
      expect(record.http.requestBody).toBeNull();
      expect(record.http.responseBody).toEqual({ok:true});
      expect(record.client).toBeNull();
      expect(record.correlationId).toBe('corr');
      expect(record.http.url).not.toContain('hidden');
      expect(mod.get(RequestLogger).isEnabled('REST')).toBe(true);
      expect(mod.get(RequestLogger).isEnabled('GRAPH')).toBe(false);
    } finally {await mod.close()}
  });

  it('sanitizes credentials and bounds traversal without reading getters', () => {
    let calls=0;
    const value={certificate:'raw-cert',password:'raw-password',nested:{secret:'raw-secret'},data:Buffer.from('raw-file'),get bad(){calls++;return 'raw-getter'}};
    const array=[0];Object.defineProperty(array,'0',{get(){calls++;return 'raw-getter'}});
    const result=snapshotBody(value);
    const arrayResult=snapshotBody(array);
    expect(calls).toBe(0);
    expect(result.json).not.toMatch(/raw-(cert|password|secret|file|getter)/);
    expect(arrayResult.json).not.toContain('raw-getter');
    expect(maskLogBody({customValue:'private'}, {maxBytes:1000,sensitiveKeys:['customValue']})).toEqual({customValue:'*******'});
    expect(sanitizeUrl('https://user:pass@example.invalid/v1?api_key=rawkey&custom=secret',['custom'])).not.toMatch(/user:pass|rawkey|secret/);
  });

  it('uses existing telemetry providers and correlates trace without creating an SDK', async () => {
    const emit=vi.fn(),count=vi.fn(),duration=vi.fn();
    const meterSpy=vi.spyOn(metrics,'getMeter').mockReturnValue({createCounter:()=>({add:count}),createHistogram:()=>({record:duration})} as never);
    const provider={getLogger:()=>({emit})} as unknown as LoggerProvider;
    const mod=await Test.createTestingModule({imports:[NestInfraLoggerModule.forRoot({...defaults,requestLogger:{enabled:true,rest:true},telemetry:{enabled:true,tracing:true,metrics:true,logs:true,loggerProvider:provider},applicationLogger:{enabled:true,level:'warn'}})]}).compile();
    try {
      const span={traceId:'a'.repeat(32),spanId:'b'.repeat(16),traceFlags:TraceFlags.SAMPLED};
      requestContext.run({correlationId:'corr',startedAt:0,req:{} as never,span},()=>{
        const record=mod.get(ApiLogRecordFactory).build(event,null);
        expect(record.traceId).toBe(span.traceId);
        expect(record.spanId).toBe(span.spanId);
        expect(record.requestId).toBe('test-1');
        mod.get(RequestLogger).log(requestEvent,null);
        mod.get(NestInfraApplicationLogger).debug('not emitted');
        mod.get(NestInfraApplicationLogger).error('SQL password=raw-secret');
      });
      expect(emit).toHaveBeenCalledTimes(2);
      expect(count).toHaveBeenCalledTimes(2);
      expect(duration).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(emit.mock.calls)).not.toContain('raw-secret');
      expect(emit.mock.calls[1][0].attributes['nest-infra.message.fingerprint']).toMatch(/^[a-f0-9]{64}$/);
      expect(mod.get(NestInfraTelemetry).activeSpan()).toBeUndefined();
    } finally {await mod.close();meterSpy.mockRestore()}
  });

  it('ships REST, outbound and application records through real HTTP without Redis, once each', async () => {
    const records:ApiLogRecord[]=[];
    const sink=createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{records.push(...JSON.parse(body));res.writeHead(200).end('ok')})});
    sink.listen(0,'127.0.0.1');await once(sink,'listening');
    @Controller('probe')
    class Probe {
      @Post() run(@Body() body:Record<string,unknown>) {return {password:body.password,ok:true}}
    }
    @Module({controllers:[Probe],imports:[NestInfraLoggerModule.forRoot({
      ...defaults,requestLogger:{enabled:true,rest:true,graphql:false,outbound:true,requestBody:true,responseBody:false},
      applicationLogger:{enabled:true,level:'info'},transport:{type:'direct',maxPending:8},
      fluentBit:{enabled:true,url:'http://127.0.0.1:'+(sink.address() as {port:number}).port,prefix:'nest_infra_test'},
    })]})
    class Root {}
    let app: Awaited<ReturnType<typeof NestFactory.create>> | undefined;
    try {
      app=await NestFactory.create(Root,{logger:false,abortOnError:false});
      await app.listen(0,'127.0.0.1');
      expect(() => app!.get(getQueueToken(API_LOG_QUEUE))).toThrow();
      const response=await fetch(await app.getUrl()+'/probe',{method:'POST',headers:{'content-type':'application/json','x-request-id':'integration-123'},body:JSON.stringify({password:'never-ship-this'})});
      expect(response.status).toBe(201);
      expect(response.headers.get('x-request-id')).toBe('integration-123');
      expect(await response.json()).toEqual({password:'never-ship-this',ok:true});
      app.get(CoreLogger).log(core);
      app.get(NestInfraApplicationLogger).log('password=never-ship-this');
      app.get(NestInfraApplicationLogger).operational('payment.completed','ok',12);
      await vi.waitFor(()=>expect(records).toHaveLength(4),{timeout:5000,interval:25});
      const rest=records.find(r=>r.kind==='REST')!;
      expect(rest.correlationId).toBe('integration-123');
      expect(rest.http.requestBody).toEqual({password:'*******'});
      expect(rest.http.responseBody).toBeNull();
      expect(records.map(r=>r.kind).sort()).toEqual(['APP','CORE','OPERATIONAL','REST']);
      expect(JSON.stringify(records)).not.toContain('never-ship-this');
    } finally {await app?.close();sink.closeAllConnections();await new Promise<void>(resolve=>sink.close(()=>resolve()))}
  },10000);
});

describe('Optional GraphQL capture and bounded delivery', () => {
  it('runs the Apollo lifecycle with the plugin enabled and redacts inline arguments', async () => {
    const { ApolloServer } = await import('@apollo/server');
    const mod=await Test.createTestingModule({imports:[NestInfraLoggerModule.forRoot({
      ...defaults,requestLogger:{enabled:true,graphql:true,requestBody:true,responseBody:false},
      telemetry:{enabled:true,logs:true,loggerProvider:{getLogger:()=>({emit:vi.fn()})} as unknown as LoggerProvider},
    })]}).compile();
    const shipper=mod.get((await import('./index')).LogShipper);
    const shipped=vi.spyOn(shipper,'ship');
    const server=new ApolloServer({
      typeDefs:'type Query { echo(password: String): String }',
      resolvers:{Query:{echo:()=> 'ok'}},
      plugins:[createRequestLogPlugin(mod.get(RequestLogger))],
    });
    try {
      const result=await server.executeOperation({query:'query Check { echo(password:"never-ship-this") }',operationName:'Check'});
      expect(result.body.kind).toBe('single');
      expect(shipped).toHaveBeenCalledTimes(1);
      const record=shipped.mock.calls[0][0];
      expect(record.kind).toBe('GRAPH');
      expect(record.http.responseBody).toBeNull();
      expect(JSON.stringify(record)).not.toContain('never-ship-this');
    } finally {await server.stop();await mod.close()}
  });

  it('bounds direct delivery during an outage and does not reject the producer', async () => {
    const { DirectLogDelivery }=await import('./direct-log-delivery');
    let release!:()=>void;
    const first=new Promise<void>(resolve=>{release=resolve});
    const send=vi.fn().mockImplementationOnce(()=>first).mockRejectedValue(new Error('sink offline'));
    const direct=new DirectLogDelivery({send},2);
    const record={requestId:'test'} as ApiLogRecord;
    direct.enqueue(record);direct.enqueue(record);
    await vi.waitFor(()=>expect(send).toHaveBeenCalledTimes(1));
    expect(()=>{for(let i=0;i<20;i++)direct.enqueue(record)}).not.toThrow();
    release();
    await direct.beforeApplicationShutdown();
    expect(send.mock.calls.flatMap(call=>call[0])).toHaveLength(4);
  });
});
