import { ConfigService } from '@nestjs/config';
import {
  ApiLogInput,
  ApiLogRecordFactory,
} from '../application/api-log-record.factory';
import { LogEnrichmentContext } from '../infrastructure/enrichment/request.enricher';

function makeFactory(): ApiLogRecordFactory {
  const config = {
    get: <T>(key: string, fallback?: T): T | string | undefined => {
      if (key === 'NEST_INFRA_LOG_SERVICE_NAME') return 'gateway';
      if (key === 'ENV') return 'test-env';
      if (key === 'GATEWAY_FLUENT_MAX_BODY_BYTES') return fallback;
      return fallback;
    },
  } as unknown as ConfigService;
  return new ApiLogRecordFactory(config);
}

function makeInput(overrides: Partial<ApiLogInput> = {}): ApiLogInput {
  return {
    requestId: 'req-1',
    kind: 'REST',
    method: 'POST',
    url: '/v1/factor',
    durationMs: 12,
    timestamp: '2026-09-08T10:00:00.000Z',
    ...overrides,
  };
}

const CONTEXT: LogEnrichmentContext = {
  correlationId: 'corr-1',
  client: { ip: '203.0.113.9', forwardedFor: null, userAgent: 'jest' },
  auth: null,
  platform: null,
};

describe('ApiLogRecordFactory', () => {
  it('record-e inbound-e kamel misaze', () => {
    const record = makeFactory().build(makeInput({ status: 200 }), CONTEXT);

    expect(record).toMatchObject({
      service: 'gateway',
      env: 'test-env',
      stream: 'inbound',
      kind: 'REST',
      level: 'info',
      correlationId: 'corr-1',
      requestId: 'req-1',
    });
    expect(record.client?.ip).toBe('203.0.113.9');
  });

  it('core ro be stream-e outbound map mikone', () => {
    const record = makeFactory().build(
      makeInput({
        kind: 'CORE',
        core: { app: 'factor', operationType: 'command' },
      }),
      CONTEXT,
    );
    expect(record.stream).toBe('outbound');
    expect(record.core).toEqual({ app: 'factor', operationType: 'command' });
  });

  it('level ra bar asas-e status/error tayin mikone', () => {
    const factory = makeFactory();
    expect(factory.build(makeInput({ status: 200 }), null).level).toBe('info');
    expect(factory.build(makeInput({ status: 404 }), null).level).toBe('warn');
    expect(factory.build(makeInput({ status: 500 }), null).level).toBe('error');
    expect(
      factory.build(makeInput({ status: 200, error: 'boom' }), null).level,
    ).toBe('error');
  });

  it('bedune context, correlationId hamun requestId ast', () => {
    const record = makeFactory().build(makeInput(), null);
    expect(record.correlationId).toBe('req-1');
    expect(record.client).toBeNull();
    expect(record.auth).toBeNull();
    expect(record.platform).toBeNull();
  });

  it('body-ha ra mask mikone', () => {
    const record = makeFactory().build(
      makeInput({ requestBody: { password: 'secret' } }),
      null,
    );
    expect(JSON.stringify(record.http.requestBody)).not.toContain('secret');
  });
});
