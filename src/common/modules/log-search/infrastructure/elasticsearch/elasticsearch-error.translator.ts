import { errors } from '@elastic/elasticsearch';
import { LogSearchErrorCode } from '../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../exceptions/log-search.exception';

/**
 * Turns an Elasticsearch client error into the refusal the caller sees. The result carries only a
 * devKey and its Persian message — never the client error's message, which can name the node url,
 * the index or the query.
 *
 * | client error | devKey | status |
 * |---|---|---|
 * | `TimeoutError` (no answer within `GATEWAY_ELASTICSEARCH_TIMEOUT_MS`) | `LOG_1006` | 504 |
 * | `ConnectionError`, `NoLivingConnectionsError` (refused, reset, DNS) | `LOG_1005` | 503 |
 * | `ResponseError` (Elasticsearch answered 4xx/5xx) | `LOG_1002` | 502 |
 * | `DeserializationError`, `ProductNotSupportedError` (not JSON, not Elasticsearch) | `LOG_1019` | 502 |
 *
 * @param error - What the client threw.
 * @returns The refusal, or null for anything that is not a client transport error (a bug in this
 *   module, for example), which the caller must rethrow unchanged.
 *
 * @example
 * translateElasticsearchError(new errors.TimeoutError('Request timed out'));
 * // LogSearchException LOG_1006 (504)
 * translateElasticsearchError(new TypeError('x is undefined')); // null
 */
export function translateElasticsearchError(
  error: unknown,
): LogSearchException | null {
  if (error instanceof errors.TimeoutError) {
    return new LogSearchException({ devKey: LogSearchErrorCode.LOG_1006 });
  }
  if (
    error instanceof errors.ConnectionError ||
    error instanceof errors.NoLivingConnectionsError
  ) {
    return new LogSearchException({ devKey: LogSearchErrorCode.LOG_1005 });
  }
  if (error instanceof errors.ResponseError) {
    return new LogSearchException({ devKey: LogSearchErrorCode.LOG_1002 });
  }
  if (
    error instanceof errors.DeserializationError ||
    error instanceof errors.ProductNotSupportedError
  ) {
    return new LogSearchException({ devKey: LogSearchErrorCode.LOG_1019 });
  }
  return null;
}

/**
 * The part of a client error that is safe for the application log: its class, its message and,
 * for an error answer, the HTTP status. The client's `meta` (request headers, which include the
 * `Authorization` header) is deliberately not touched.
 *
 * @param error - What the client threw.
 * @returns A one-line description.
 *
 * @example
 * describeElasticsearchError(new errors.ConnectionError('connect ECONNREFUSED 198.51.100.1:9200'));
 * // 'ConnectionError: connect ECONNREFUSED 198.51.100.1:9200'
 */
export function describeElasticsearchError(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const status =
    error instanceof errors.ResponseError && error.statusCode !== undefined
      ? ` (status ${error.statusCode})`
      : '';
  return `${error.name}: ${error.message}${status}`;
}
