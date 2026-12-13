import { ConfigService } from '@nestjs/config';
import {
  currentRequestContext,
  RequestContextStore,
} from '../infrastructure/request-context';
import { RequestContextMiddleware } from './request-context.middleware';
import { RequestLogger } from '../modules/request-logger/application/request-logger.service';
import { NextFunction, Request, Response } from 'express';

const CORRELATION_HEADER = 'x-request-id';
const ALT_CORRELATION_HEADER = 'x-correlation-id';
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type LogEntry = Parameters<RequestLogger['log']>[0];

interface FakeHttp {
  req: Request;
  res: Response;
  responseHeaders: Record<string, string>;
  finish: () => void;
}

function makeHttp(
  url: string,
  statusCode = 200,
  requestHeaders: Record<string, string | string[] | number> = {},
): FakeHttp {
  const responseHeaders: Record<string, string> = {};
  const finishListeners: Array<() => void> = [];
  const req = {
    url,
    originalUrl: url,
    method: 'GET',
    headers: requestHeaders,
    body: {},
  } as unknown as Request;
  const res = {
    statusCode,
    setHeader: (key: string, value: string) => {
      responseHeaders[key] = value;
    },
    on: (event: string, listener: () => void) => {
      if (event === 'finish') finishListeners.push(listener);
    },
  } as unknown as Response;
  return {
    req,
    res,
    responseHeaders,
    finish: () => finishListeners.forEach((listener) => listener()),
  };
}

class TrackingRequestLogger {
  readonly entries: LogEntry[] = [];

  log(entry: LogEntry): void {
    this.entries.push(entry);
  }
}

function makeMiddleware(): {
  middleware: RequestContextMiddleware;
  logger: TrackingRequestLogger;
} {
  const logger = new TrackingRequestLogger();
  return {
    middleware: new RequestContextMiddleware(
      logger as unknown as RequestLogger,
      new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']}),
    ),
    logger,
  };
}

const noop: NextFunction = () => undefined;

describe('RequestContextMiddleware', () => {
  describe('correlation id', () => {
    it('generates a uuid v4 and sets it on the response when the request carries none', () => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test');

      middleware.use(http.req, http.res, noop);

      expect(http.responseHeaders[CORRELATION_HEADER]).toMatch(UUID_V4);
    });

    it('reuses x-request-id', () => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        [CORRELATION_HEADER]: 'incoming-id-123',
      });

      middleware.use(http.req, http.res, noop);

      expect(http.responseHeaders[CORRELATION_HEADER]).toBe('incoming-id-123');
    });

    it('falls back to x-correlation-id', () => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        [ALT_CORRELATION_HEADER]: 'alt-incoming-id-456',
      });

      middleware.use(http.req, http.res, noop);

      expect(http.responseHeaders[CORRELATION_HEADER]).toBe(
        'alt-incoming-id-456',
      );
    });

    it('prefers x-request-id over x-correlation-id', () => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        [CORRELATION_HEADER]: 'preferred-id',
        [ALT_CORRELATION_HEADER]: 'alt-id',
      });

      middleware.use(http.req, http.res, noop);

      expect(http.responseHeaders[CORRELATION_HEADER]).toBe('preferred-id');
    });

    it('takes the first value of an array header', () => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        [CORRELATION_HEADER]: ['first-id', 'second-id'],
      });

      middleware.use(http.req, http.res, noop);

      expect(http.responseHeaders[CORRELATION_HEADER]).toBe('first-id');
    });

    it('trims surrounding whitespace', () => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        [CORRELATION_HEADER]: '  trimmed-id  ',
      });

      middleware.use(http.req, http.res, noop);

      expect(http.responseHeaders[CORRELATION_HEADER]).toBe('trimmed-id');
    });

    it.each([
      ['empty', ''],
      ['whitespace only', '   '],
      ['non-string', 123],
    ])('generates a new id when the header is %s', (_label, value) => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, { [CORRELATION_HEADER]: value });

      middleware.use(http.req, http.res, noop);

      expect(http.responseHeaders[CORRELATION_HEADER]).toMatch(UUID_V4);
    });
  });

  describe('request context', () => {
    it('runs next() exactly once inside the context holding the id, start time and request', () => {
      const { middleware } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        [CORRELATION_HEADER]: 'ctx-id',
      });
      const before = Date.now();
      const seen: Array<RequestContextStore | undefined> = [];

      middleware.use(http.req, http.res, () => {
        seen.push(currentRequestContext());
      });

      expect(seen).toHaveLength(1);
      expect(seen[0]?.correlationId).toBe('ctx-id');
      expect(seen[0]?.req).toBe(http.req);
      expect(seen[0]?.startedAt).toBeGreaterThanOrEqual(before);
      expect(seen[0]?.startedAt).toBeLessThanOrEqual(Date.now());
    });

    it('gives each request its own context', () => {
      const { middleware } = makeMiddleware();
      const first = makeHttp('/v1/a', 200, { [CORRELATION_HEADER]: 'id-a' });
      const second = makeHttp('/v1/b', 200, { [CORRELATION_HEADER]: 'id-b' });
      const seen: string[] = [];

      middleware.use(first.req, first.res, () =>
        seen.push(currentRequestContext()?.correlationId ?? ''),
      );
      middleware.use(second.req, second.res, () =>
        seen.push(currentRequestContext()?.correlationId ?? ''),
      );

      expect(seen).toEqual(['id-a', 'id-b']);
    });
  });

  describe('finish logging', () => {
    it('logs nothing before the response finishes', () => {
      const { middleware, logger } = makeMiddleware();
      const http = makeHttp('/v1/test');

      middleware.use(http.req, http.res, noop);

      expect(logger.entries).toHaveLength(0);
    });

    it('logs one REST record with the request data on finish', () => {
      const { middleware, logger } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        [CORRELATION_HEADER]: 'log-id',
      });

      middleware.use(http.req, http.res, noop);
      http.finish();

      expect(logger.entries).toHaveLength(1);
      expect(logger.entries[0]).toMatchObject({
        requestId: 'log-id',
        method: 'GET',
        url: '/v1/test',
        requestType: 'REST',
        requestBody: {},
        responseStatus: 200,
        error: undefined,
        contentType: null,
      });
      expect(logger.entries[0].durationMs).toBeGreaterThanOrEqual(0);
      expect(logger.entries[0].timestamp).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
    });

    it('records the content type when present', () => {
      const { middleware, logger } = makeMiddleware();
      const http = makeHttp('/v1/test', 200, {
        'content-type': 'application/json',
      });

      middleware.use(http.req, http.res, noop);
      http.finish();

      expect(logger.entries[0].contentType).toBe('application/json');
    });

    it.each([400, 404, 500])(
      'marks status %i as failed before reaching the handler',
      (status) => {
        const { middleware, logger } = makeMiddleware();
        const http = makeHttp('/v1/test', status);

        middleware.use(http.req, http.res, noop);
        http.finish();

        expect(logger.entries[0].responseStatus).toBe(status);
        expect(logger.entries[0].error).toBe(
          'request failed before reaching the handler',
        );
      },
    );

    it('does not mark status 399 as failed', () => {
      const { middleware, logger } = makeMiddleware();
      const http = makeHttp('/v1/test', 399);

      middleware.use(http.req, http.res, noop);
      http.finish();

      expect(logger.entries[0].error).toBeUndefined();
    });

    it('does not log a request an interceptor already logged', () => {
      const { middleware, logger } = makeMiddleware();
      const http = makeHttp('/v1/test');

      middleware.use(http.req, http.res, () => {
        const store = currentRequestContext();
        if (store) store.logged = true;
      });
      http.finish();

      expect(logger.entries).toHaveLength(0);
    });

    it.each([
      '/gateway/swagger',
      '/gateway/swagger/index.html',
      '/gateway/health/liveness',
      '/swagger/json',
      '/queues/amqp',
      '/graphql',
    ])('does not log excluded path %s', (url) => {
      const { middleware, logger } = makeMiddleware();
      const http = makeHttp(url);

      middleware.use(http.req, http.res, noop);
      http.finish();

      expect(logger.entries).toHaveLength(0);
    });

    it('logs a path that only contains an excluded word', () => {
      const { middleware, logger } = makeMiddleware();
      const http = makeHttp('/v1/graphql-report');

      middleware.use(http.req, http.res, noop);
      http.finish();

      expect(logger.entries).toHaveLength(1);
    });
  });
});
