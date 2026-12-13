import { ConfigService } from '@nestjs/config';
import {
  currentRequestContext,
  markRequestLogged,
} from '../../../infrastructure/request-context';
import { RequestContextMiddleware } from '../../../middleware/request-context.middleware';
import { RequestLogger } from '../application/request-logger.service';
import { NextFunction, Request, Response } from 'express';

function makeReqRes(
  url: string,
  statusCode: number,
): {
  req: Request;
  res: Response;
  headers: Record<string, string>;
  finish: () => void;
} {
  const headers: Record<string, string> = {};
  const listeners: Array<() => void> = [];
  const req = {
    url,
    method: 'GET',
    headers: {},
  } as unknown as Request;
  const res = {
    statusCode,
    setHeader: (key: string, value: string) => {
      headers[key] = value;
    },
    on: (event: string, cb: () => void) => {
      if (event === 'finish') listeners.push(cb);
    },
  } as unknown as Response;

  return { req, res, headers, finish: () => listeners.forEach((cb) => cb()) };
}

function makeLogger(): { logger: RequestLogger; calls: unknown[][] } {
  const calls: unknown[][] = [];
  return {
    logger: {
      log: (...args: unknown[]) => calls.push(args),
    } as unknown as RequestLogger,
    calls,
  };
}

const noop: NextFunction = () => undefined;

describe('RequestContextMiddleware', () => {
  it('correlationId misaze va to header mizare', () => {
    const { logger } = makeLogger();
    const { req, res, headers } = makeReqRes('/v1/factor', 200);

    new RequestContextMiddleware(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']})).use(req, res, noop);

    expect(headers['x-request-id']).toHaveLength(36);
  });

  it('correlationId-e vorudi ro tarjih mide', () => {
    const { logger } = makeLogger();
    const { req, res, headers } = makeReqRes('/v1/factor', 200);
    (req.headers as Record<string, string>)['x-request-id'] = 'upstream-1';

    new RequestContextMiddleware(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']})).use(req, res, noop);

    expect(headers['x-request-id']).toBe('upstream-1');
  });

  it('context ro baraye next dar dastres mizare', () => {
    const { logger } = makeLogger();
    const { req, res } = makeReqRes('/v1/factor', 200);
    let seen: string | undefined;

    new RequestContextMiddleware(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']})).use(req, res, () => {
      seen = currentRequestContext()?.correlationId;
    });

    expect(seen).toHaveLength(36);
  });

  it('vaghti hich adapter-i log nakarde, khodesh log mikone', () => {
    const { logger, calls } = makeLogger();
    const { req, res, finish } = makeReqRes('/v1/factor', 401);

    new RequestContextMiddleware(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']})).use(req, res, noop);
    finish();

    expect(calls).toHaveLength(1);
    const [event] = calls[0] as [{ responseStatus: number; error?: string }];
    expect(event.responseStatus).toBe(401);
    expect(event.error).toBeDefined();
  });

  it('vaghti interceptor log karde, dobare log nemikone', () => {
    const { logger, calls } = makeLogger();
    const { req, res, finish } = makeReqRes('/v1/factor', 200);

    new RequestContextMiddleware(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']})).use(req, res, () => {
      markRequestLogged();
    });
    finish();

    expect(calls).toHaveLength(0);
  });

  it('graphql va swagger ro log nemikone', () => {
    const { logger, calls } = makeLogger();
    for (const url of ['/graphql', '/swagger', '/gateway/health']) {
      const { req, res, finish } = makeReqRes(url, 200);
      new RequestContextMiddleware(logger, new ConfigService({NEST_INFRA_LOG_EXCLUDED_PREFIXES:['/gateway/swagger','/gateway/health']})).use(req, res, noop);
      finish();
    }
    expect(calls).toHaveLength(0);
  });
});
