import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Optional,
} from '@nestjs/common';
import {
  currentRequestContext,
  markRequestLogged,
} from '../../../../../infrastructure/request-context';
import { enrichFromRequest } from '../../../../log-shipper/infrastructure/enrichment/request.enricher';
import { RequestLogger } from '../../../application/request-logger.service';
import { RequestApiLogEvent } from '../../queue/request-api-log.event';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { catchError, Observable, tap, throwError } from 'rxjs';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class RequestLogInterceptor implements NestInterceptor {
  private readonly EXCLUDED_PREFIXES = [
    '/swagger',
    '/queues',
    '/graphql',
  ];

  constructor(private readonly requestLogger: RequestLogger, @Optional() private readonly config?: ConfigService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (this.config?.get<boolean>('NEST_INFRA_LOG_REST',true) === false || context.getType() !== 'http') {
      return next.handle();
    }

    const ctx = context.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();
    // originalUrl first: an interceptor runs AFTER routing, where `url` has been rewritten.
    const url: string = request.originalUrl ?? request.url ?? '';

    if ([...this.EXCLUDED_PREFIXES, ...(this.config?.get<string[]>('NEST_INFRA_LOG_EXCLUDED_PREFIXES', []) ?? [])].some((prefix) => prefix.length > 0 && url.startsWith(prefix))) {
      return next.handle();
    }

    const store = currentRequestContext();
    const requestId = store?.correlationId ?? uuidv4();
    // Claim this request so the middleware safety-net stays quiet.
    markRequestLogged();
    const startedAt = Date.now();
    let errorMessage: string | undefined;
    let responseBody: unknown;

    response.on('finish', () => {
      try {
      // Enrich here, not at intercept() entry: req.user is set by the auth
      // guard and req.platform by the platform guard, both after this point.
      const enrichment = enrichFromRequest(request, requestId);

      const event: RequestApiLogEvent = {
        requestId,
        method: request.method ?? 'GET',
        url,
        requestType: 'REST',
        operation: request.route?.path,
        requestBody: request.body,
        responseStatus: response.statusCode,
        responseBody,
        durationMs: Math.max(0, Date.now() - startedAt),
        error: errorMessage,
        timestamp: new Date().toISOString(),
        contentType: request.headers['content-type'] ?? null,
      };
      this.requestLogger.log(event, enrichment);
      } catch { /* Logging must never fail a request. */ }
    });

    return next.handle().pipe(
      tap({
        next: (data) => {
          if (this.config?.get<boolean>('NEST_INFRA_LOG_RESPONSE_BODY',true) !== false) responseBody = data;
        },
      }),
      catchError((error) => {
        errorMessage = (error as Error)?.message ?? 'Request failed';
        return throwError(() => error);
      }),
    );
  }
}
