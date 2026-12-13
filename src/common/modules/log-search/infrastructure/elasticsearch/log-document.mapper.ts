import {
  LogEntryAuth,
  LogEntryClient,
  LogEntryCore,
  LogEntryDetail,
  LogEntryPlatform,
  LogEntrySummary,
} from '../../domain/log-entry';
import { LogSortValue } from '../../domain/log-search-criteria';
import { diagnosticText, sanitizeUrl } from '../../../log-shipper/infrastructure/masking/request-sanitizer';
import { maskLogBody } from '../../../log-shipper/infrastructure/masking/log-body.masker';

/** A JSON object read from Elasticsearch: untrusted, so every value is looked at before use. */
interface JsonObject {
  [key: string]: unknown;
}

/**
 * One search hit after its envelope was checked: the document id, its `_source`, and the sort
 * values Elasticsearch returned for it (null when the request had no sort).
 *
 * @example
 * const hit: LogSearchHit = { id: 'pX3-PZIBm5d0kPqVQ1aZ', source: { traceId: 'abc-1' }, sort: ['2026-10-07T10:32:11.123Z', 'abc-1'] };
 */
export interface LogSearchHit {
  id: string;
  source: JsonObject;
  sort: LogSortValue[] | null;
}

/**
 * What a search response has to look like for its hits to be used. Anything else (an HTML error
 * page behind a proxy, a different API's answer) is reported as an invalid response.
 */
export interface LogSearchHits {
  hits: LogSearchHit[];
  timedOut: boolean;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSortValue(value: unknown): value is LogSortValue {
  return (
    value === null ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function at(source: JsonObject, path: string): unknown {
  let current: unknown = source;
  for (const key of path.split('.')) {
    if (!isObject(current)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

function text(source: JsonObject, path: string): string | null {
  const value = at(source, path);
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function num(source: JsonObject, path: string): number | null {
  const value = at(source, path);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function bool(source: JsonObject, path: string): boolean | null {
  const value = at(source, path);
  return typeof value === 'boolean' ? value : null;
}

function texts(source: JsonObject, path: string): string[] {
  const value = at(source, path);
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function readHit(value: unknown): LogSearchHit | null {
  if (!isObject(value) || typeof value._id !== 'string') {
    return null;
  }
  if (!isObject(value._source)) {
    return null;
  }
  if (value.sort === undefined) {
    return { id: value._id, source: value._source, sort: null };
  }
  if (!Array.isArray(value.sort)) {
    return null;
  }
  const sort: unknown[] = value.sort;
  if (!sort.every(isSortValue)) {
    return null;
  }
  return {
    id: value._id,
    source: value._source,
    sort: sort.filter(isSortValue),
  };
}

/**
 * Checks the envelope of a `_search` response and pulls out its hits.
 *
 * @param response - The response body exactly as the client returned it.
 * @returns The hits and whether Elasticsearch hit its own time limit, or null when the response is
 *   not a search result (no `hits.hits` array, a hit without a string `_id`, a `_source` that is
 *   not an object, a `sort` that is not a list of scalars).
 *
 * @example
 * readLogSearchHits({ timed_out: false, hits: { hits: [{ _id: 'a', _source: {}, sort: ['2026-10-07T10:00:00Z', 'r1'] }] } });
 * // { timedOut: false, hits: [{ id: 'a', source: {}, sort: ['2026-10-07T10:00:00Z', 'r1'] }] }
 * readLogSearchHits('<html>Bad gateway</html>'); // null
 */
export function readLogSearchHits(response: unknown): LogSearchHits | null {
  if (!isObject(response) || !isObject(response.hits)) {
    return null;
  }
  const raw = response.hits.hits;
  if (!Array.isArray(raw)) {
    return null;
  }
  const hits: LogSearchHit[] = [];
  for (const item of raw) {
    const hit = readHit(item);
    if (!hit) {
      return null;
    }
    hits.push(hit);
  }
  return { hits, timedOut: response.timed_out === true };
}

/**
 * Maps one hit to what a search result shows. Missing or wrongly typed values become null rather
 * than failing the page; `timestamp` falls back to `@timestamp` for a record without its own.
 *
 * @param hit - A hit from {@link readLogSearchHits}.
 * @returns The summary of the record.
 *
 * @example
 * mapLogSummary({ id: 'a', sort: null, source: { '@timestamp': '2026-10-07T10:00:00.000Z', level: 'error', http: { status: 500 } } });
 * // { id: 'a', timestamp: '2026-10-07T10:00:00.000Z', indexedAt: '2026-10-07T10:00:00.000Z', level: 'error', statusCode: 500, ... }
 */
export function mapLogSummary(hit: LogSearchHit, sensitiveKeys: readonly string[] = []): LogEntrySummary {
  const s = hit.source;
  const indexedAt = text(s, '@timestamp');
  return {
    id: hit.id,
    timestamp: text(s, 'timestamp') ?? indexedAt,
    indexedAt,
    level: text(s, 'level'),
    service: text(s, 'service'),
    environment: text(s, 'env'),
    kind: text(s, 'kind'),
    stream: text(s, 'stream'),
    traceId: text(s, 'traceId'),
    ...(text(s, 'spanId') ? {spanId:text(s,'spanId')} : {}),
    ...(text(s, 'messageFingerprint') ? {messageFingerprint:text(s,'messageFingerprint')} : {}),
    ...(text(s, 'outcome') ? {outcome:text(s,'outcome')} : {}),
    requestId: text(s, 'requestId'),
    correlationId: text(s, 'correlationId'),
    method: text(s, 'http.method'),
    path: sanitizeUrl(text(s, 'http.url'), sensitiveKeys) || null,
    operation: diagnosticText(text(s, 'http.operation')) || null,
    statusCode: num(s, 'http.status'),
    durationMs: num(s, 'http.durationMs'),
    message: diagnosticText(text(s, 'http.error')) || null,
    coreApp: text(s, 'core.app'),
    username: text(s, 'auth.username'),
    productSlug: text(s, 'platform.productSlug'),
    chainSlug: text(s, 'platform.chainSlug'),
  };
}

function mapClient(s: JsonObject): LogEntryClient | null {
  if (!isObject(at(s, 'client'))) {
    return null;
  }
  return {
    ip: text(s, 'client.ip'),
    forwardedFor: text(s, 'client.forwardedFor'),
    userAgent: text(s, 'client.userAgent'),
  };
}

function mapAuth(s: JsonObject): LogEntryAuth | null {
  if (!isObject(at(s, 'auth'))) {
    return null;
  }
  return {
    present: bool(s, 'auth.present'),
    scheme: text(s, 'auth.scheme'),
    subject: text(s, 'auth.subject'),
    username: text(s, 'auth.username'),
    clientId: text(s, 'auth.clientId'),
    issuer: text(s, 'auth.issuer'),
    roles: texts(s, 'auth.roles'),
    issuedAt: text(s, 'auth.issuedAt'),
    expiresAt: text(s, 'auth.expiresAt'),
    tokenFingerprint: text(s, 'auth.tokenFingerprint'),
  };
}

function mapPlatform(s: JsonObject): LogEntryPlatform | null {
  if (!isObject(at(s, 'platform'))) {
    return null;
  }
  return {
    productId: text(s, 'platform.productId'),
    productSlug: text(s, 'platform.productSlug'),
    chainId: text(s, 'platform.chainId'),
    chainSlug: text(s, 'platform.chainSlug'),
  };
}

function mapCore(s: JsonObject): LogEntryCore | null {
  if (!isObject(at(s, 'core'))) {
    return null;
  }
  return {
    app: text(s, 'core.app'),
    operationType: text(s, 'core.operationType'),
  };
}

/**
 * Maps one hit to the detail view of a record.
 *
 * The bodies go through `maskLogBody` again — the same rules (`censorshipObjectValue` plus the
 * app-config secret keys) that ran when the record was shipped — so a record shipped before a key
 * was added to those rules, or by an older build, still comes out masked. Only known fields are
 * copied: an unexpected field in the document is never passed through.
 *
 * @param args.hit - A hit from {@link readLogSearchHits}.
 * @param args.maxBodyBytes - The size cap `maskLogBody` applies (`GATEWAY_FLUENT_MAX_BODY_BYTES`).
 * @returns The record's detail.
 *
 * @example
 * mapLogDetail({ hit: { id: 'a', sort: null, source: { http: { requestBody: { password: 'x' } } } }, maxBodyBytes: 32768 }).requestBody;
 * // { password: '*******' }
 */
export function mapLogDetail(args: {
  hit: LogSearchHit;
  maxBodyBytes: number;
  sensitiveKeys?: readonly string[];
}): LogEntryDetail {
  const s = args.hit.source;
  const maskOptions = { maxBytes: args.maxBodyBytes, sensitiveKeys: args.sensitiveKeys };
  return {
    ...mapLogSummary(args.hit, args.sensitiveKeys),
    requestBody: maskLogBody(at(s, 'http.requestBody'), maskOptions),
    responseBody: maskLogBody(at(s, 'http.responseBody'), maskOptions),
    client: mapClient(s),
    auth: mapAuth(s),
    platform: mapPlatform(s),
    core: mapCore(s),
  };
}
