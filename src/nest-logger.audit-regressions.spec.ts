import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { WorkflowCompiler, WorkflowExecutor, NestWorkflowLogger, AlsWorkflowStepScope } from '@nest-infra/workflow';
import { NestInfraLoggerModule } from './nest-logger.module';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import { RequestLogger } from './common/modules/request-logger/application/request-logger.service';
import { RequestLogInterceptor } from './common/modules/request-logger/infrastructure/adapters/rest/request-log.interceptor';
import { extractClientIp, extractForwardedFor } from './common/modules/log-shipper/infrastructure/enrichment/client-ip.extractor';
import { extractAuth } from './common/modules/log-shipper/infrastructure/enrichment/jwt-claims.extractor';
import { enrichFromRequest } from './common/modules/log-shipper/infrastructure/enrichment/request.enricher';
import { FluentBitLogSink, joinFluentEndpoint } from './common/modules/log-shipper/infrastructure/http/fluent-bit-log-sink';
import { NoopLogSink } from './common/modules/log-shipper/infrastructure/http/noop-log-sink';
import { ElasticsearchLogConnection } from './common/modules/log-search/infrastructure/elasticsearch/elasticsearch-log-connection';
import { LogFieldResolver } from './common/modules/log-search/infrastructure/elasticsearch/log-field.resolver';
import { GetLogEntryUseCase } from './common/modules/log-search/application/get-log-entry/get-log-entry.usecase';
import { GetLogEntryWorkflow } from './common/modules/log-search/application/get-log-entry/get-log-entry.workflow';
import { FetchLogEntryStep } from './common/modules/log-search/application/get-log-entry/steps/fetch-log-entry.step';
import { ILogSearchGateway } from './common/modules/log-search/application/ports/log-search.gateway';
import { ApiLogRecordFactory } from './common/modules/log-shipper/application/api-log-record.factory';
import { of } from 'rxjs';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import type { Request, Response } from 'express';

describe('Audit regressions & edge cases', () => {
  describe('NestInfraLoggerModule.forRoot validation & trimming', () => {
    it('rejects invalid transport type, blank serviceName/environment, and non-positive numeric limits', () => {
      expect(() =>
        NestInfraLoggerModule.forRoot({
          serviceName: '   ',
          environment: 'test',
        }),
      ).toThrow('serviceName');

      expect(() =>
        NestInfraLoggerModule.forRoot({
          serviceName: 'app',
          environment: 'test',
          transport: { type: 'kafka' as never },
        }),
      ).toThrow('Invalid logger transport');

      expect(() =>
        NestInfraLoggerModule.forRoot({
          serviceName: 'app',
          environment: 'test',
          masking: { maxBodyBytes: 0 },
        }),
      ).toThrow('Invalid logger option: maxBodyBytes');

      expect(() =>
        NestInfraLoggerModule.forRoot({
          serviceName: 'app',
          environment: 'test',
          transport: { type: 'direct', maxPending: -1 },
        }),
      ).toThrow('Invalid logger option: maxPending');

      expect(() =>
        NestInfraLoggerModule.forRoot({
          serviceName: 'app',
          environment: 'test',
          fluentBit: { enabled: true, url: '   ', prefix: 'logs_app' },
          transport: { type: 'direct' },
        }),
      ).toThrow('Fluent Bit URL');
    });

    it('trims serviceName and environment in configured providers', async () => {
      const mod = await Test.createTestingModule({
        imports: [
          NestInfraLoggerModule.forRoot({
            serviceName: '  my-service  ',
            environment: '  staging  ',
          }),
        ],
      }).compile();
      try {
        const record = mod.get(ApiLogRecordFactory).build(
          {
            requestId: 'r1',
            kind: 'REST',
            method: 'GET',
            url: '/ping',
            durationMs: 1,
            timestamp: '2026-10-07T10:00:00.000Z',
          },
          null,
        );
        expect(record.service).toBe('my-service');
        expect(record.env).toBe('staging');
      } finally {
        await mod.close();
      }
    });
  });

  describe('Enrichment edge cases', () => {
    it('joins array x-forwarded-for headers so public hops in later entries are found', () => {
      const headers = { 'x-forwarded-for': ['10.0.0.1', '127.0.0.2, 169.254.1.1', '203.0.113.42'] };
      expect(extractClientIp(headers)).toBe('203.0.113.42');
      expect(extractForwardedFor(headers)).toBe('10.0.0.1, 127.0.0.2, 169.254.1.1, 203.0.113.42');
    });

    it('skips IPv6 link-local fe80:: and unspecified ::/0.0.0.0 when picking public hop', () => {
      expect(
        extractClientIp({ 'x-forwarded-for': 'fe80::1, ::, 0.0.0.0, 198.51.100.77' }),
      ).toBe('198.51.100.77');
    });

    it('handles tab-separated Authorization header and array authorization header', () => {
      const payload = Buffer.from(JSON.stringify({ sub: 'u-99' })).toString('base64url');
      const token = `hdr.${payload}.sig`;
      expect(extractAuth(`Bearer\t${token}`)?.subject).toBe('u-99');

      const enriched = enrichFromRequest(
        { headers: { authorization: [`Bearer ${token}`] as unknown as string } },
        'corr-1',
      );
      expect(enriched.auth?.subject).toBe('u-99');
    });
  });

  describe('Excluded prefixes empty-string defense', () => {
    it('ignores empty string in excludedPrefixes for both middleware and interceptor', () => {
      const calls: unknown[] = [];
      const logger = { log: (...args: unknown[]) => calls.push(args) } as unknown as RequestLogger;
      const config = new ConfigService({ NEST_INFRA_LOG_EXCLUDED_PREFIXES: [''] });

      // Middleware
      const finishListeners: Array<() => void> = [];
      const req = { url: '/v1/orders', originalUrl: '/v1/orders', method: 'GET', headers: {} } as unknown as Request;
      const res = {
        statusCode: 200,
        setHeader: vi.fn(),
        on: (ev: string, cb: () => void) => {
          if (ev === 'finish') finishListeners.push(cb);
        },
      } as unknown as Response;

      new RequestContextMiddleware(logger, config).use(req, res, () => undefined);
      finishListeners.forEach((fn) => fn());
      expect(calls).toHaveLength(1);

      // Interceptor
      const intListeners: Array<() => void> = [];
      const ctx = {
        getType: () => 'http',
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => ({
            statusCode: 200,
            on: (ev: string, cb: () => void) => {
              if (ev === 'finish') intListeners.push(cb);
            },
          }),
        }),
      } as unknown as ExecutionContext;
      const next: CallHandler = { handle: () => of({ ok: true }) };

      new RequestLogInterceptor(logger, config).intercept(ctx, next).subscribe();
      intListeners.forEach((fn) => fn());
      expect(calls).toHaveLength(2);
    });
  });

  describe('LogSearch regressions', () => {
    it('GetLogEntryUseCase preserves spanId, messageFingerprint, and outcome', async () => {
      const gateway: ILogSearchGateway = {
        search: vi.fn(),
        findById: vi.fn().mockResolvedValue({
          id: 'doc-1',
          timestamp: '2026-10-07T10:00:00.000Z',
          indexedAt: '2026-10-07T10:00:01.000Z',
          level: 'info',
          service: 'svc',
          environment: 'prod',
          kind: 'OPERATIONAL',
          stream: 'internal',
          traceId: 't-1',
          spanId: 'span-1234',
          messageFingerprint: 'f'.repeat(64),
          outcome: 'ok',
          requestId: 'r-1',
          correlationId: 'c-1',
          method: null,
          path: null,
          operation: 'job.done',
          statusCode: null,
          durationMs: 12,
          message: null,
          coreApp: null,
          username: null,
          productSlug: null,
          chainSlug: null,
          requestBody: null,
          responseBody: null,
          client: null,
          auth: null,
          platform: null,
          core: null,
        }),
      };

      const compiler = new WorkflowCompiler();
      compiler.register(new GetLogEntryWorkflow(new FetchLogEntryStep(gateway)));
      const executor = new WorkflowExecutor(
        { runWithoutTransaction: (fn) => fn(), runInTransaction: async () => { throw new Error('forbidden'); } },
        { enqueue: async () => { throw new Error('forbidden'); }, dispatchSync: async () => { throw new Error('forbidden'); } },
        new NestWorkflowLogger(),
        new AlsWorkflowStepScope(),
      );
      const useCase = new GetLogEntryUseCase(compiler, executor);

      const entry = await useCase.execute({ id: 'doc-1' });
      expect(entry.spanId).toBe('span-1234');
      expect(entry.messageFingerprint).toBe('f'.repeat(64));
      expect(entry.outcome).toBe('ok');
    });

    it('LogFieldResolver isolates cached mappings per index pattern', async () => {
      const resolver = new LogFieldResolver();
      const readFieldCaps = vi.fn(async (req: { index?: string | string[] }) => {
        if (req.index === 'idx-a-*') {
          return { fields: { traceId: { keyword: { type: 'keyword', searchable: true, aggregatable: true } } } };
        }
        return {
          fields: {
            traceId: { text: { type: 'text', searchable: true, aggregatable: false } },
            'traceId.keyword': { keyword: { type: 'keyword', searchable: true, aggregatable: true } },
          },
        };
      });

      const fieldsA = await resolver.resolve({ index: 'idx-a-*', readFieldCaps });
      const fieldsB = await resolver.resolve({ index: 'idx-b-*', readFieldCaps });

      expect(fieldsA.traceId.keyword).toBe('traceId');
      expect(fieldsB.traceId.keyword).toBe('traceId.keyword');
      expect(readFieldCaps).toHaveBeenCalledTimes(2);
    });

    it('ElasticsearchLogConnection treats whitespace-only URL as unconfigured without throwing', () => {
      const conn = new ElasticsearchLogConnection(
        new ConfigService({
          GATEWAY_ELASTICSEARCH_URL: '   ',
          GATEWAY_FLUENT_PREFIX: 'logs_app',
          NEST_INFRA_LOG_SEARCH_ENABLED: false,
        }),
      );
      expect(conn.client).toBeNull();
    });
  });

  describe('FluentBitLogSink & NoopLogSink', () => {
    it('trims URL whitespace in joinFluentEndpoint and handles empty batch + shutdown cleanly', async () => {
      expect(joinFluentEndpoint('  http://fluent:9880/  ', '  /tag  ')).toBe(
        'http://fluent:9880/tag',
      );
      expect(joinFluentEndpoint('  http://fluent:9880  ', '')).toBe(
        'http://fluent:9880',
      );

      const sink = new FluentBitLogSink(
        new ConfigService({ GATEWAY_FLUENT_API: 'http://127.0.0.1:9880' }),
      );
      await expect(sink.send([])).resolves.toBeUndefined();
      expect(() => sink.onApplicationShutdown()).not.toThrow();

      const noop = new NoopLogSink();
      await expect(noop.send([])).resolves.toBeUndefined();
    });
  });
});
