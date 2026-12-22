import { ApolloServerPlugin, BaseContext } from '@apollo/server';
import {
  currentRequestContext,
  markRequestLogged,
} from '../../../../../infrastructure/request-context';
import {
  enrichFromRequest,
  LoggableRequestLike,
} from '../../../../log-shipper/infrastructure/enrichment/request.enricher';
import { RequestLogger } from '../../../application/request-logger.service';
import { RequestApiLogEvent } from '../../queue/request-api-log.event';
import { v4 as uuidv4 } from 'uuid';

import { parseStructuredGraphqlQuery } from './graphql-query.parser';

interface GatewayGraphqlContext extends BaseContext {
  req?: LoggableRequestLike;
}

export function createRequestLogPlugin(
  requestLogger: RequestLogger,
): ApolloServerPlugin<GatewayGraphqlContext> {
  return {
    async requestDidStart({ request }) {
      if (request.operationName === 'IntrospectionQuery') {
        markRequestLogged();
        return;
      }
      if (!requestLogger.isEnabled('GRAPH')) {
        return;
      }

      const store = currentRequestContext();
      const requestId = store?.correlationId ?? uuidv4();
      const startedAt = Date.now();

      return {
        async willSendResponse({ request, response, contextValue }) {
          try {
          const body = (response.body ?? {}) as {
            singleResult?: {
              data?: unknown;
              errors?: { message: string }[];
            };
          };
          const errors = body.singleResult?.errors;
          const structured = requestLogger.capturesRequestBody
            ? parseStructuredGraphqlQuery(request.query, request.operationName)
            : null;

          // the platform guard only resolves HTTP requests, so platform is expected
          // to be null here — enrichment still yields ip/auth.
          const req = currentRequestContext()?.req ?? contextValue?.req;
          const enrichment = req ? enrichFromRequest(req, requestId) : null;

          const event: RequestApiLogEvent = {
            requestId,
            method: 'GRAPHQL',
            url: request.operationName ?? 'anonymous',
            requestType: 'GRAPH',
            operation: request.operationName ?? undefined,
            requestBody: requestLogger.capturesRequestBody ? {
              ...(structured ?? {}),
              variables: request.variables,
            } : undefined,
            responseStatus: response.http?.status ?? 200,
            responseBody: requestLogger.capturesResponseBody ? body.singleResult : undefined,
            durationMs: Math.max(0, Date.now() - startedAt),
            error:
              errors && errors.length > 0
                ? errors.map((e) => e.message).join('; ')
                : undefined,
            timestamp: new Date().toISOString(),
          };
          markRequestLogged();
          requestLogger.log(event, enrichment);
          } catch { /* Logging must never fail a request. */ }
        },
      };
    },
  };
}
