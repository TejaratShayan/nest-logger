/**
 * Where each searchable value sits in the api log document Fluent Bit stores (`ApiLogRecord`,
 * nested JSON), keyed by the name the search API uses. This is the one place the document's shape
 * is spelled out for querying; the mapper reads the same paths back.
 *
 * The record has no `message`, `host`, `pod`, `container` or `application` field: the error text
 * is `http.error`, and the closest thing to an application is the core app of an outbound call.
 */
export const LOG_STRING_FIELDS = {
  traceId: 'traceId',
  requestId: 'requestId',
  correlationId: 'correlationId',
  service: 'service',
  environment: 'env',
  level: 'level',
  kind: 'kind',
  stream: 'stream',
  method: 'http.method',
  path: 'http.url',
  operation: 'http.operation',
  message: 'http.error',
  coreApp: 'core.app',
  username: 'auth.username',
  productSlug: 'platform.productSlug',
  chainSlug: 'platform.chainSlug',
} as const;

/** A search API name of a string field of the log document. */
export type LogStringField = keyof typeof LOG_STRING_FIELDS;

/** The time Fluent Bit stamped the record with; the window filters and the sort use it. */
export const LOG_TIMESTAMP_FIELD = '@timestamp';

/** The HTTP status, a number in the document. */
export const LOG_STATUS_FIELD = 'http.status';

/**
 * The fields the free-text `search` looks in: the error message, the url and the operation name.
 * Never the whole document, and never the bodies.
 */
export const LOG_SEARCH_TEXT_FIELDS: readonly LogStringField[] = [
  'message',
  'path',
  'operation',
];

/**
 * What a search result returns of each record (`_source` includes). The bodies, the client and
 * the token claims are left out of the list and only read by the detail view.
 */
export const LOG_SUMMARY_SOURCE_FIELDS: readonly string[] = [
  LOG_TIMESTAMP_FIELD,
  'timestamp',
  'level',
  'service',
  'env',
  'kind',
  'stream',
  'traceId',
  'spanId',
  'messageFingerprint',
  'outcome',
  'requestId',
  'correlationId',
  'http.method',
  'http.url',
  'http.operation',
  'http.status',
  'http.durationMs',
  'http.error',
  'core.app',
  'auth.username',
  'platform.productSlug',
  'platform.chainSlug',
];
