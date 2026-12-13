import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { NestInfraLoggerModule, ApiLogRecordFactory, LogShipper, RequestLogger, CoreLogger, SearchLogsUseCase, GetLogEntryUseCase, ElasticsearchLogConnection, maskLogBody } from './index';
import { devKeyOf } from './common/modules/log-search/test/helpers';

describe('NestInfraLoggerModule', () => {
  it('starts without Redis or Elasticsearch and uses the caller service name', async () => {
    const module = await Test.createTestingModule({ imports:[NestInfraLoggerModule.forRoot({
      serviceName:'example-app', environment:'test', sensitiveKeys:['accountSecret'],
    })] }).compile();
    try {
      expect(module.get(RequestLogger)).toBeDefined();
      expect(module.get(CoreLogger)).toBeDefined();
      expect(module.get(LogShipper)).toBeDefined();
      expect(module.get(GetLogEntryUseCase)).toBeDefined();
      expect(module.get(ElasticsearchLogConnection).client).toBeNull();
      const record = module.get(ApiLogRecordFactory).build({
        requestId:'r1',kind:'REST',method:'POST',url:'/v1',durationMs:1,timestamp:new Date().toISOString(),
        requestBody:{accountSecret:'abc',authorization:'Bearer token'},
      },null);
      expect(record.service).toBe('example-app');
      expect(record.env).toBe('test');
      expect(record.http.requestBody).toEqual({accountSecret:'*******',authorization:'*******'});
      expect(await devKeyOf(module.get(SearchLogsUseCase).execute({filters:{}}))).toBe('LOG_1004');
    } finally { await module.close(); }
  });

  it('rejects invalid index configuration and missing Redis for shipping', () => {
    expect(() => NestInfraLoggerModule.forRoot({serviceName:'app',environment:'test',elasticsearch:{url:'http://localhost:9200'},indexPrefix:'logs/*'})).toThrow('indexPrefix');
    expect(() => NestInfraLoggerModule.forRoot({serviceName:'app',environment:'test',fluentBit:{url:'http://localhost:9880'},indexPrefix:'logs_app'})).toThrow('Redis');
  });

  it('masks recursive and case-variant sensitive data without throwing', () => {
    const input:any = {PASSWORD:'secret',nested:{apiKey:'secret'}};
    expect(maskLogBody(input,{maxBytes:1000})).toEqual({PASSWORD:'*******',nested:{apiKey:'*******'}});
    input.circular=input;
    expect(maskLogBody(input,{maxBytes:1000})).toEqual({unserializable:true});
  });
});
