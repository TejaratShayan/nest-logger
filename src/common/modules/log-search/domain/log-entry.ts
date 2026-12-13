/**
 * What the log panel shows of one api log record, read back from Elasticsearch.
 *
 * The record is the one `LogShipper` sends through Fluent Bit (`ApiLogRecord`): one inbound REST or
 * GraphQL request, or one outbound core call. Every field is nullable because the document comes
 * from an outside store and older records may lack a field; nothing is invented to fill a gap.
 *
 * @example
 * const entry: LogEntrySummary = {
 *   id: 'pX3-PZIBm5d0kPqVQ1aZ',
 *   timestamp: '2026-10-07T10:32:11.123Z',
 *   indexedAt: '2026-10-07T10:32:11.410Z',
 *   level: 'error',
 *   service: 'gateway',
 *   environment: 'production',
 *   kind: 'REST',
 *   stream: 'inbound',
 *   traceId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33',
 *   requestId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33',
 *   correlationId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33',
 *   method: 'POST',
 *   path: '/v1/example-product/main/items',
 *   operation: '/v1/:productSlug/:chainSlug/items',
 *   statusCode: 500,
 *   durationMs: 182,
 *   message: 'RabbitMQ connection failed',
 *   coreApp: null,
 *   username: 'example-user',
 *   productSlug: 'example-product',
 *   chainSlug: 'main',
 * };
 */
export interface LogEntrySummary {
  /** Elasticsearch's document id; the key `gateway_logEntry` takes. */
  id: string;
  /** When gateway produced the record (`timestamp`), or `indexedAt` when the record has none. */
  timestamp: string | null;
  /** When Fluent Bit received the record (`@timestamp`); results are sorted by it. */
  indexedAt: string | null;
  /** `info`, `warn` or `error` as stored. */
  level: string | null;
  service: string | null;
  /** The deployment name (`env` in the record: `ENV`, else `NODE_ENV`). */
  environment: string | null;
  /** `REST`, `GRAPH` or `CORE`. */
  kind: string | null;
  /** `inbound` (a request gateway received) or `outbound` (a call gateway made to core). */
  stream: string | null;
  /** The id a caller receives in an error body and in the `x-trace-id` header. */
  traceId: string | null;
  spanId?: string | null;
  messageFingerprint?: string | null;
  outcome?: string | null;
  /** This hop's own id. */
  requestId: string | null;
  /** The inbound request id every core call it triggered shares. */
  correlationId: string | null;
  method: string | null;
  /** The request url (REST), the operation name (GraphQL) or the core url (CORE). */
  path: string | null;
  /** The route pattern (REST) or the GraphQL operation name. */
  operation: string | null;
  statusCode: number | null;
  durationMs: number | null;
  /** The error message the request ended with (`http.error`), or null when it succeeded. */
  message: string | null;
  /** The core application of an outbound call. */
  coreApp: string | null;
  /** The token's `preferred_username`. */
  username: string | null;
  productSlug: string | null;
  chainSlug: string | null;
}

/**
 * Where the request came from. The ip is the first public hop of `x-forwarded-for`.
 *
 * @example
 * const client: LogEntryClient = { ip: '192.0.2.20', forwardedFor: '192.0.2.20, 198.51.100.1', userAgent: 'Mozilla/5.0' };
 */
export interface LogEntryClient {
  ip: string | null;
  forwardedFor: string | null;
  userAgent: string | null;
}

/**
 * The caller's token claims. The token itself was never logged; `tokenFingerprint` (a truncated
 * SHA-256) only ties two records to the same credential. The Keycloak session id is left out.
 *
 * @example
 * const auth: LogEntryAuth = {
 *   present: true, scheme: 'Bearer', subject: 'f1e2…', username: 'example-user', clientId: 'gateway-panel',
 *   issuer: 'https://identity.example/realms/demo', roles: ['support-user'], issuedAt: '2026-10-07T10:00:00.000Z',
 *   expiresAt: '2026-10-07T10:30:00.000Z', tokenFingerprint: '3fa9c2d1e0b4a7f6',
 * };
 */
export interface LogEntryAuth {
  present: boolean | null;
  scheme: string | null;
  subject: string | null;
  username: string | null;
  clientId: string | null;
  issuer: string | null;
  roles: string[];
  issuedAt: string | null;
  expiresAt: string | null;
  tokenFingerprint: string | null;
}

/**
 * The product and chain the request ran under, when it had one.
 *
 * @example
 * const platform: LogEntryPlatform = { productId: '42', productSlug: 'example-product', chainId: '7', chainSlug: 'main' };
 */
export interface LogEntryPlatform {
  productId: string | null;
  productSlug: string | null;
  chainId: string | null;
  chainSlug: string | null;
}

/**
 * The core application and operation type of an outbound call.
 *
 * @example
 * const core: LogEntryCore = { app: 'payment', operationType: 'COMMAND' };
 */
export interface LogEntryCore {
  app: string | null;
  operationType: string | null;
}

/**
 * One log record with everything the panel's detail view shows. The request and response bodies
 * are masked again on the way out (`maskLogBody`), on top of the masking applied when they were
 * shipped.
 *
 * @example
 * const detail: LogEntryDetail = {
 *   ...summary,
 *   requestBody: { amount: 1000, password: '*******' },
 *   responseBody: null,
 *   client: { ip: '192.0.2.20', forwardedFor: null, userAgent: 'Mozilla/5.0' },
 *   auth: null,
 *   platform: { productId: '42', productSlug: 'example-product', chainId: '7', chainSlug: 'main' },
 *   core: null,
 * };
 */
export interface LogEntryDetail extends LogEntrySummary {
  requestBody: unknown;
  responseBody: unknown;
  client: LogEntryClient | null;
  auth: LogEntryAuth | null;
  platform: LogEntryPlatform | null;
  core: LogEntryCore | null;
}
