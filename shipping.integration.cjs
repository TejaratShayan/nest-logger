// Optional shipping integration test: disposable Redis + real Nest HTTP and BullMQ + mock Fluent Bit.
require('reflect-metadata');
const { execFileSync }=require('node:child_process');
const { createServer }=require('node:http');
const { setTimeout: sleep }=require('node:timers/promises');
const assert=require('node:assert/strict');
const { Module, Controller, Post, Body }=require('@nestjs/common');
const { NestFactory }=require('@nestjs/core');
const { NestInfraLoggerModule }=require('./dist');
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',timeout:15000}).trim();
async function main(){
  let app, container, sink;
  try {
    container=docker('run','--rm','-d','-p','127.0.0.1::6379','redis:7-alpine');
    const port=Number(docker('port',container,'6379/tcp').split(':').pop());
    for(let i=0;i<20;i++){try{if(docker('exec',container,'redis-cli','ping')==='PONG')break;}catch{}await sleep(250)}
    const records=[];
    sink=createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{records.push(...JSON.parse(body));res.writeHead(200).end('ok')})});
    await new Promise(resolve=>sink.listen(0,'127.0.0.1',resolve));
    class Probe { run(body){return {ok:true,apiKey:body.password}} }
    Controller('probe')(Probe);
    Post()(Probe.prototype,'run',Object.getOwnPropertyDescriptor(Probe.prototype,'run'));
    Body()(Probe.prototype,'run',0);
    Reflect.defineMetadata('design:paramtypes',[Object],Probe.prototype,'run');
    class Root {}
    Module({controllers:[Probe],imports:[NestInfraLoggerModule.forRoot({
      serviceName:'logger-integration',environment:'test',indexPrefix:'nest_infra_test',
      redis:{connection:{host:'127.0.0.1',port}},fluentBit:{url:'http://127.0.0.1:'+sink.address().port}
    })]})(Root);
    app=await NestFactory.create(Root,{logger:false,abortOnError:false});
    await app.listen(0,'127.0.0.1');
    const response=await fetch(await app.getUrl()+'/probe',{method:'POST',headers:{'content-type':'application/json','x-request-id':'integration-123'},body:JSON.stringify({password:'never-ship-this'})});
    assert.equal(response.status,201);
    assert.equal(response.headers.get('x-request-id'),'integration-123');
    await response.json();
    for(let i=0;i<50&&!records.length;i++)await sleep(200);
    assert.equal(records.length,1);
    const record=records[0];
    assert.equal(record.service,'logger-integration');
    assert.equal(record.correlationId,'integration-123');
    assert.equal(record.http.requestBody.password,'*******');
    assert.equal(record.http.responseBody.apiKey,'*******');
    assert(!JSON.stringify(record).includes('never-ship-this'));
    console.log('PASS: HTTP -> request context -> masking -> BullMQ/Redis -> HTTP log sink');
  } finally {
    if(app)await app.close();
    if(sink)await new Promise(resolve=>sink.close(resolve));
    if(container)docker('stop',container);
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
