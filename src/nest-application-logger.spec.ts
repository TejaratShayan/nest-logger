import { ConfigService } from '@nestjs/config';
import { metrics, TraceFlags } from '@opentelemetry/api';
import { SeverityNumber, type LoggerProvider } from '@opentelemetry/api-logs';
import type { Queue } from 'bullmq';
import { requestContext } from './common/infrastructure/request-context';
import { ApiLogRecordFactory } from './common/modules/log-shipper/application/api-log-record.factory';
import { LogShipper } from './common/modules/log-shipper/application/log-shipper.service';
import type { ApiLogRecord } from './common/modules/log-shipper/domain/api-log-record';
import { CoreLogger } from './infrastructure/core/logging/core-logger';
import { NestInfraApplicationLogger } from './nest-application-logger';
import { NestInfraTelemetry } from './nest-telemetry';
import { DirectLogDelivery } from './direct-log-delivery';

describe('NestInfraApplicationLogger', () => {
  const makeHarness = (
    options: ConstructorParameters<typeof NestInfraApplicationLogger>[2],
  ) => {
    const shipped: ApiLogRecord[] = [];
    const shipper = {
      ship: vi.fn((r: ApiLogRecord) => shipped.push(r)),
    } as unknown as LogShipper;
    const telemetry = new NestInfraTelemetry({ enabled: true, tracing: true });
    const logger = new NestInfraApplicationLogger(
      'billing',
      'prod',
      options,
      shipper,
      telemetry,
    );
    return { logger, shipped, shipper };
  };

  it('respects level threshold and falls back to info on invalid runtime level', () => {
    const { logger, shipped } = makeHarness({
      enabled: true,
      level: 'invalid-level' as never,
    });
    logger.debug('hidden');
    logger.log('visible');
    logger.warn('visible-warn');
    logger.error('visible-err');

    expect(shipped.map((r) => r.level)).toEqual(['info', 'warn', 'error']);
    expect(shipped.every((r) => r.kind === 'APP' && r.stream === 'internal')).toBe(true);
    expect(JSON.stringify(shipped)).not.toContain('visible');
  });

  it('validates operational event names and clamps invalid durationMs to 0', () => {
    const { logger, shipped } = makeHarness({ enabled: true, level: 'debug' });
    logger.operational('UPPERCASE', 'ok', 10);
    logger.operational('bad-dash', 'ok', 10);
    logger.operational('1starts_with_digit', 'ok', 10);
    logger.operational('job.completed', 'ok', -50);
    logger.operational('job.failed', 'error', Number.NaN);

    expect(shipped).toHaveLength(2);
    expect(shipped[0]).toMatchObject({
      kind: 'OPERATIONAL',
      level: 'info',
      outcome: 'ok',
      http: expect.objectContaining({ operation: 'job.completed', durationMs: 0 }),
    });
    expect(shipped[1]).toMatchObject({
      kind: 'OPERATIONAL',
      level: 'error',
      outcome: 'error',
      http: expect.objectContaining({ operation: 'job.failed', durationMs: 0 }),
    });
  });

  it('correlates with requestContext and active span', () => {
    const { logger, shipped } = makeHarness({ enabled: true, level: 'info' });
    const span = {
      traceId: '1'.repeat(32),
      spanId: '2'.repeat(16),
      traceFlags: TraceFlags.SAMPLED,
    };

    requestContext.run(
      { correlationId: 'corr-abc', startedAt: Date.now(), req: {}, span },
      () => {
        logger.log({ sensitive: 'never-stored' });
      },
    );

    expect(shipped[0].correlationId).toBe('corr-abc');
    expect(shipped[0].traceId).toBe(span.traceId);
    expect(shipped[0].spanId).toBe(span.spanId);
    expect(shipped[0].messageFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('NestInfraTelemetry', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is a complete no-op when disabled', () => {
    const emit = vi.fn();
    const provider = { getLogger: () => ({ emit }) } as unknown as LoggerProvider;
    const telemetry = new NestInfraTelemetry({
      enabled: false,
      tracing: true,
      metrics: true,
      logs: true,
      loggerProvider: provider,
    });

    expect(telemetry.activeSpan()).toBeUndefined();
    telemetry.observe({
      timestamp: new Date().toISOString(),
      service: 'svc',
      env: 'test',
      level: 'info',
      stream: 'inbound',
      kind: 'REST',
      correlationId: 'c1',
      traceId: 'c1',
      requestId: 'r1',
      http: {
        method: 'GET',
        url: '/',
        operation: null,
        status: 200,
        durationMs: 5,
        requestBody: null,
        responseBody: null,
        error: null,
      },
      client: null,
      auth: null,
      platform: null,
      core: null,
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('fails open when meter or loggerProvider throws', () => {
    vi.spyOn(metrics, 'getMeter').mockImplementation(() => {
      throw new Error('meter broken');
    });
    const provider = {
      getLogger: () => {
        throw new Error('logger broken');
      },
    } as unknown as LoggerProvider;

    const telemetry = new NestInfraTelemetry({
      enabled: true,
      metrics: true,
      logs: true,
      loggerProvider: provider,
    });

    expect(() =>
      telemetry.observe({
        timestamp: new Date().toISOString(),
        service: 'svc',
        env: 'test',
        level: 'error',
        stream: 'internal',
        kind: 'OPERATIONAL',
        correlationId: 'c1',
        traceId: 'c1',
        requestId: 'r1',
        outcome: 'error',
        http: {
          method: '',
          url: '',
          operation: 'op',
          status: null,
          durationMs: 12,
          requestBody: null,
          responseBody: null,
          error: null,
        },
        client: null,
        auth: null,
        platform: null,
        core: null,
      }),
    ).not.toThrow();
  });

  it('maps severity and optional attributes accurately when emitting OTel logs', () => {
    const emit = vi.fn();
    const provider = { getLogger: () => ({ emit }) } as unknown as LoggerProvider;
    const telemetry = new NestInfraTelemetry({
      enabled: true,
      logs: true,
      loggerProvider: provider,
    });

    telemetry.observe({
      timestamp: new Date().toISOString(),
      service: 'svc',
      env: 'staging',
      level: 'warn',
      stream: 'outbound',
      kind: 'CORE',
      correlationId: 'c1',
      traceId: 't1',
      spanId: 's1',
      requestId: 'r1',
      outcome: 'ok',
      http: {
        method: 'POST',
        url: '/core',
        operation: 'core.op',
        status: 429,
        durationMs: 42,
        requestBody: null,
        responseBody: null,
        error: null,
      },
      client: null,
      auth: null,
      platform: null,
      core: { app: 'payments', operationType: 'command' },
    });

    expect(emit).toHaveBeenCalledWith({
      severityNumber: SeverityNumber.WARN,
      severityText: 'WARN',
      body: 'nest-infra.core',
      attributes: {
        'service.name': 'svc',
        'deployment.environment': 'staging',
        'nest-infra.request.id': 'r1',
        'nest-infra.correlation.id': 'c1',
        'nest-infra.trace.id': 't1',
        'nest-infra.span.id': 's1',
        'http.response.status_code': 429,
        'nest-infra.duration_ms': 42,
        'nest-infra.outcome': 'ok',
      },
    });
  });
});

describe('LogShipper and CoreLogger', () => {
  const sampleRecord: ApiLogRecord = {
    timestamp: '2026-10-07T10:00:00.000Z',
    service: 'svc',
    env: 'test',
    level: 'info',
    stream: 'outbound',
    kind: 'CORE',
    correlationId: 'c1',
    traceId: 'c1',
    requestId: 'r1',
    http: {
      method: 'POST',
      url: '/core',
      operation: 'op',
      status: 200,
      durationMs: 3,
      requestBody: null,
      responseBody: null,
      error: null,
    },
    client: null,
    auth: null,
    platform: null,
    core: { app: 'ledger', operationType: 'command' },
  };

  it('observes telemetry even when shipping is disabled', () => {
    const observe = vi.fn();
    const enqueue = vi.fn();
    const shipper = new LogShipper(
      undefined,
      { enqueue } as unknown as DirectLogDelivery,
      { observe } as unknown as NestInfraTelemetry,
      new ConfigService({ NEST_INFRA_LOG_SHIPPING_ENABLED: false }),
    );

    shipper.ship(sampleRecord);
    expect(observe).toHaveBeenCalledWith(sampleRecord);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('swallows BullMQ queue rejection without unhandled rejection', async () => {
    const add = vi.fn().mockRejectedValue(new Error('redis down'));
    const shipper = new LogShipper(
      { add } as unknown as Queue,
      undefined,
      undefined,
      new ConfigService({ NEST_INFRA_LOG_SHIPPING_ENABLED: true }),
    );

    expect(() => shipper.ship(sampleRecord)).not.toThrow();
    await Promise.resolve();
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('CoreLogger correlates outbound calls to inbound requestContext', () => {
    const shipped: ApiLogRecord[] = [];
    const config = new ConfigService({
      NEST_INFRA_LOG_SERVICE_NAME: 'gateway',
      ENV: 'test',
      NEST_INFRA_LOG_OUTBOUND: true,
      NEST_INFRA_LOG_INCLUDE_CONTEXT: true,
    });
    const factory = new ApiLogRecordFactory(config);
    const shipper = { ship: (r: ApiLogRecord) => shipped.push(r) } as unknown as LogShipper;
    const coreLogger = new CoreLogger(shipper, factory, config);

    requestContext.run(
      {
        correlationId: 'inbound-corr-9',
        startedAt: Date.now(),
        req: { headers: { 'x-forwarded-for': '203.0.113.5' } },
      },
      () => {
        coreLogger.log({
          requestId: 'core-req-1',
          method: 'POST',
          url: 'https://core.internal/pay?token=secret',
          coreModule: 'payment',
          operationType: 'command',
          responseStatus: 200,
          durationMs: 15,
          timestamp: '2026-10-07T10:00:00.000Z',
        });
      },
    );

    expect(shipped).toHaveLength(1);
    expect(shipped[0].correlationId).toBe('inbound-corr-9');
    expect(shipped[0].requestId).toBe('core-req-1');
    expect(shipped[0].client?.ip).toBe('203.0.113.5');
    expect(shipped[0].http.url).toBe('https://core.internal/pay?token=*******');
  });
});
