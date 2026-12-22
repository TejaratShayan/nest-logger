import { Injectable, NestMiddleware, Optional } from '@nestjs/common';
import {
  requestContext,
  RequestContextStore,
} from '../infrastructure/request-context';
import { enrichFromRequest } from '../modules/log-shipper/infrastructure/enrichment/request.enricher';
import { RequestLogger } from '../modules/request-logger/application/request-logger.service';
import { ConfigService } from '@nestjs/config';
import { NestInfraTelemetry } from '../../nest-telemetry';
import { NextFunction, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';

const CORRELATION_HEADER = 'x-request-id';
const ALT_CORRELATION_HEADER = 'x-correlation-id';

const EXCLUDED_PREFIXES = [
  '/swagger',
  '/queues',
  // Owned by the Apollo plugin, which logs it as a GRAPH record.
  '/graphql',
];

function inboundCorrelationId(req: Request): string | null {
  const candidates = [
    req.headers[CORRELATION_HEADER],
    req.headers[ALT_CORRELATION_HEADER],
  ];
  for (const candidate of candidates) {
    const value = Array.isArray(candidate) ? candidate[0] : candidate;
    if (typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value.trim())) {
      return value.trim();
    }
  }
  return null;
}

/**
 * Opens the async context every api log hangs off. Runs for every route,
 * `/graphql` included, so the Apollo plugin and any core call made during a
 * resolver share one correlation id.
 *
 * It deliberately stores the request *reference* rather than a pre-built log
 * context: `req.user` (authentication guard) and `req.platform` (the platform guard) are
 * populated after this middleware, so enrichment must be deferred to emit
 * time.
 *
 * It also acts as the safety net for requests that die before any interceptor
 * runs — a throwing guard such as the platform guard. Without this, such an error
 * would carry a traceId the caller could not find in Fluent Bit.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  constructor(private readonly requestLogger: RequestLogger, @Optional() private readonly config?: ConfigService, @Optional() private readonly telemetry?: NestInfraTelemetry) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const correlationId = inboundCorrelationId(req) ?? uuidv4();
    res.setHeader(CORRELATION_HEADER, correlationId);

    const store: RequestContextStore = {
      correlationId,
      span: this.telemetry?.activeSpan(),
      startedAt: Date.now(),
      req,
    };

    requestContext.run(store, () => {
      if (this.config?.get<boolean>('NEST_INFRA_LOG_REST',true) !== false) res.on('finish', () => {
        try {
        if (store.logged) {
          return;
        }
        // originalUrl first: it is never rewritten, while `url` is.
        const url: string = req.originalUrl ?? req.url ?? '';
        if ([...EXCLUDED_PREFIXES, ...(this.config?.get<string[]>('NEST_INFRA_LOG_EXCLUDED_PREFIXES', []) ?? [])].some((prefix) => prefix.length > 0 && url.startsWith(prefix))) {
          return;
        }

        this.requestLogger.log(
          {
            requestId: correlationId,
            method: req.method ?? 'GET',
            url,
            requestType: 'REST',
            requestBody: req.body,
            responseStatus: res.statusCode,
            durationMs: Math.max(0, Date.now() - store.startedAt),
            error:
              res.statusCode >= 400
                ? 'request failed before reaching the handler'
                : undefined,
            timestamp: new Date().toISOString(),
            contentType: req.headers['content-type'] ?? null,
          },
          enrichFromRequest(req, correlationId),
        );
        } catch { /* Logging must never fail a request. */ }
      });

      next();
    });
  }
}
