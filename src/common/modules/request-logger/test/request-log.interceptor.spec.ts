import { ConfigService } from '@nestjs/config';
import { CallHandler, ExecutionContext } from '@nestjs/common';
import { requestContext } from '../../../infrastructure/request-context';
import { RequestLogger } from '../application/request-logger.service';
import { RequestLogInterceptor } from '../infrastructure/adapters/rest/request-log.interceptor';
import { of, throwError } from 'rxjs';

interface FakeRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: unknown;
  route?: { path: string };
  platform?: { product?: { id: string; slug: string } };
  user?: { sub: string };
}

function makeContext(request: FakeRequest): {
  context: ExecutionContext;
  finish: () => void;
  response: { statusCode: number };
} {
  const listeners: Array<() => void> = [];
  const response = {
    statusCode: 200,
    on: (event: string, cb: () => void) => {
      if (event === 'finish') listeners.push(cb);
    },
  };
  const context = {
    getType: () => 'http',
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ExecutionContext;

  return {
    context,
    finish: () => listeners.forEach((cb) => cb()),
    response,
  };
}

function makeHandler(value: unknown = { ok: true }): CallHandler {
  return { handle: () => of(value) };
}

function makeLogger(): { logger: RequestLogger; calls: unknown[][] } {
  const calls: unknown[][] = [];
  const logger = {
    log: (...args: unknown[]) => calls.push(args),
  } as unknown as RequestLogger;
  return { logger, calls };
}

describe('RequestLogInterceptor', () => {
  it('masir-haye excluded ro log nemikone', () => {
    const { logger, calls } = makeLogger();
    const { context, finish } = makeContext({
      url: '/gateway/swagger',
      method: 'GET',
      headers: {},
    });

    new RequestLogInterceptor(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']}))
      .intercept(context, makeHandler())
      .subscribe();
    finish();

    expect(calls).toHaveLength(0);
  });

  it('context-e gheyre-http ro rad mikone', () => {
    const { logger, calls } = makeLogger();
    const context = { getType: () => 'graphql' } as unknown as ExecutionContext;

    new RequestLogInterceptor(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']}))
      .intercept(context, makeHandler())
      .subscribe();

    expect(calls).toHaveLength(0);
  });

  it('event ro rooye finish ba enrichment mifreste', () => {
    const { logger, calls } = makeLogger();
    const request: FakeRequest = {
      url: '/v1/factor',
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.9' },
      body: { amount: 10 },
      route: { path: '/v1/factor' },
    };
    const { context, finish } = makeContext(request);

    new RequestLogInterceptor(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']}))
      .intercept(context, makeHandler())
      .subscribe();
    finish();

    expect(calls).toHaveLength(1);
    const [event, enrichment] = calls[0] as [
      { url: string; responseStatus: number; requestType: string },
      { client: { ip: string | null } },
    ];
    expect(event.url).toBe('/v1/factor');
    expect(event.requestType).toBe('REST');
    expect(event.responseStatus).toBe(200);
    expect(enrichment.client.ip).toBe('203.0.113.9');
  });

  it('platform-e bad az shoru-e intercept ro ham mibinad', () => {
    const { logger, calls } = makeLogger();
    const request: FakeRequest = {
      url: '/v1/factor',
      method: 'GET',
      headers: {},
    };
    const { context, finish } = makeContext(request);

    new RequestLogInterceptor(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']}))
      .intercept(context, makeHandler())
      .subscribe();

    // guard/middleware fill these in after intercept() has already run
    request.platform = { product: { id: 'p-1', slug: 'example-product' } };
    request.user = { sub: 'user-9' };
    finish();

    const [, enrichment] = calls[0] as [
      unknown,
      { platform: { productSlug: string | null } | null },
    ];
    expect(enrichment.platform?.productSlug).toBe('example-product');
  });

  it('correlationId ro az request context migire', () => {
    const { logger, calls } = makeLogger();
    const { context, finish } = makeContext({
      url: '/v1/factor',
      method: 'GET',
      headers: {},
    });

    requestContext.run(
      { correlationId: 'corr-77', startedAt: Date.now(), req: {} },
      () => {
        new RequestLogInterceptor(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']}))
          .intercept(context, makeHandler())
          .subscribe();
      },
    );
    finish();

    const [event] = calls[0] as [{ requestId: string }];
    expect(event.requestId).toBe('corr-77');
  });

  it('khata ra sabt mikone va dobare partab mikone', () => {
    const { logger, calls } = makeLogger();
    const { context, finish } = makeContext({
      url: '/v1/factor',
      method: 'GET',
      headers: {},
    });
    const handler: CallHandler = {
      handle: () => throwError(() => new Error('boom')),
    };

    let thrown: Error | null = null;
    new RequestLogInterceptor(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']}))
      .intercept(context, handler)
      .subscribe({ error: (e: Error) => (thrown = e) });
    finish();

    expect(thrown).not.toBeNull();
    const [event] = calls[0] as [{ error?: string }];
    expect(event.error).toBe('boom');
  });
});
