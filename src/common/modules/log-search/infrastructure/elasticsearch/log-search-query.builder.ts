import { estypes } from '@elastic/elasticsearch';
import {
  LogSearchCriteria,
  LogSearchFilters,
} from '../../domain/log-search-criteria';
import {
  LOG_SEARCH_TEXT_FIELDS,
  LOG_STATUS_FIELD,
  LOG_STRING_FIELDS,
  LOG_SUMMARY_SOURCE_FIELDS,
  LOG_TIMESTAMP_FIELD,
  LogStringField,
} from './log-document.fields';
import { ResolvedLogFields } from './log-field.resolver';

type Query = estypes.QueryDslQueryContainer;

/**
 * Sort values come back as formatted strings, not epoch numbers: the same string then goes back
 * as `search_after`, and a `date_nanos` field's nanosecond number would not survive a JavaScript
 * number.
 */
const TIMESTAMP_SORT_FORMAT = 'strict_date_optional_time_nanos';

/** The filters matched exactly (identifiers and enumerations). */
const EXACT_FILTERS: readonly LogStringField[] = [
  'traceId',
  'requestId',
  'correlationId',
  'service',
  'environment',
  'level',
  'kind',
  'stream',
  'method',
  'operation',
  'coreApp',
  'username',
  'productSlug',
  'chainSlug',
];

/**
 * An exact match: `term` on the keyword field. A field with only a text mapping falls back to
 * `match_phrase`; an unmapped field keeps a `term` on its own name, which matches nothing, as no
 * record has it.
 */
function exactClause(
  fields: ResolvedLogFields,
  name: LogStringField,
  value: string,
): Query {
  const field = fields[name];
  if (field.keyword) {
    return { term: { [field.keyword]: value } };
  }
  if (field.text) {
    return { match_phrase: { [field.text]: value } };
  }
  return { term: { [LOG_STRING_FIELDS[name]]: value } };
}

/**
 * `path`: the words of the given path in order anywhere in the url, so `/api/payment` finds the
 * inbound `/v1/example-product/main/api/payment?x=1` and the outbound `http://core/api/payment`. With
 * only a keyword mapping it becomes a `prefix` match, never a leading wildcard.
 */
function pathClause(fields: ResolvedLogFields, value: string): Query {
  const field = fields.path;
  if (field.text) {
    return { match_phrase: { [field.text]: value } };
  }
  if (field.keyword) {
    return { prefix: { [field.keyword]: value } };
  }
  return { term: { [LOG_STRING_FIELDS.path]: value } };
}

/** `message`: every word of the value in the error message (`match`, operator `and`). */
function messageClause(fields: ResolvedLogFields, value: string): Query {
  const field = fields.message;
  if (field.text) {
    return { match: { [field.text]: { query: value, operator: 'and' } } };
  }
  return exactClause(fields, 'message', value);
}

/**
 * `search`: every word of the value in one of the error message, the url and the operation name
 * (`multi_match`, operator `and`). The field list is always explicit — an empty list would make
 * Elasticsearch search every field of the document.
 */
function searchClause(fields: ResolvedLogFields, value: string): Query {
  const targets = LOG_SEARCH_TEXT_FIELDS.map(
    (name) =>
      fields[name].text ?? fields[name].keyword ?? LOG_STRING_FIELDS[name],
  );
  return {
    multi_match: {
      query: value,
      fields: targets,
      operator: 'and',
      lenient: true,
    },
  };
}

/**
 * The structured and free-text clauses of a search, one per given filter. They all go in a
 * `bool.filter` (AND, no scoring, cacheable): results are ordered by time, not relevance.
 *
 * @param args.filters - The filters the caller gave.
 * @param args.fields - The resolved mapping of the log fields.
 * @returns One clause per filter, in a stable order.
 *
 * @example
 * buildLogFilterClauses({ filters: { service: 'gateway', statusCode: 500 }, fields });
 * // [{ term: { 'service.keyword': 'gateway' } }, { term: { 'http.status': 500 } }]
 */
export function buildLogFilterClauses(args: {
  filters: Readonly<LogSearchFilters>;
  fields: ResolvedLogFields;
}): Query[] {
  const { filters, fields } = args;
  const clauses: Query[] = [];

  for (const name of EXACT_FILTERS) {
    const value = filters[name];
    if (value !== undefined) {
      clauses.push(exactClause(fields, name, value));
    }
  }
  if (filters.statusCode !== undefined) {
    clauses.push({ term: { [LOG_STATUS_FIELD]: filters.statusCode } });
  }
  if (filters.path !== undefined) {
    clauses.push(pathClause(fields, filters.path));
  }
  if (filters.message !== undefined) {
    clauses.push(messageClause(fields, filters.message));
  }
  if (filters.search !== undefined) {
    clauses.push(searchClause(fields, filters.search));
  }
  return clauses;
}

/**
 * Newest first by `@timestamp`, then the `requestId` keyword as a tie-breaker so `search_after`
 * never skips or repeats a record that shares a millisecond with another. `unmapped_type` keeps an
 * index that lacks a field from failing the whole search.
 *
 * @param fields - The resolved mapping of the log fields.
 * @returns The `sort` of a log search.
 *
 * @example
 * buildLogSort(fields);
 * // [{ '@timestamp': { order: 'desc', format: 'strict_date_optional_time_nanos', unmapped_type: 'date' } },
 * //  { 'requestId.keyword': { order: 'asc', unmapped_type: 'keyword' } }]
 */
export function buildLogSort(
  fields: ResolvedLogFields,
): estypes.SortCombinations[] {
  const tieBreaker =
    fields.requestId.keyword ?? `${LOG_STRING_FIELDS.requestId}.keyword`;
  return [
    {
      [LOG_TIMESTAMP_FIELD]: {
        order: 'desc',
        format: TIMESTAMP_SORT_FORMAT,
        unmapped_type: 'date',
      },
    },
    { [tieBreaker]: { order: 'asc', unmapped_type: 'keyword' } },
  ];
}

/**
 * The `_search` request of one page of a log search.
 *
 * - the window is a `range` on `@timestamp`, so Elasticsearch skips the daily indices outside it;
 * - `size` is the page size plus one: the extra record only tells whether another page exists;
 * - `_source` is limited to the summary fields, `track_total_hits` is off (no count is shown);
 * - `timeout` makes Elasticsearch stop its own work at the same limit the client waits, and
 *   partial results are refused, so a failed shard is an error, not a silently short page.
 *
 * @param args.criteria - The resolved search.
 * @param args.fields - The resolved mapping of the log fields.
 * @param args.index - The log index pattern.
 * @param args.timeoutMs - `GATEWAY_ELASTICSEARCH_TIMEOUT_MS`.
 * @returns The request for `client.search`.
 *
 * @example
 * buildLogSearchRequest({
 *   criteria: { filters: { traceId: 'abc-1' }, from, to, limit: 100, after: null },
 *   fields,
 *   index: 'nest_infra_gateway-*',
 *   timeoutMs: 5000,
 * });
 * // { index: 'nest_infra_gateway-*', size: 101, query: { bool: { filter: [term, range] } }, sort: [...], ... }
 */
export function buildLogSearchRequest(args: {
  criteria: LogSearchCriteria;
  fields: ResolvedLogFields;
  index: string;
  timeoutMs: number;
}): estypes.SearchRequest {
  const { criteria, fields, index, timeoutMs } = args;
  const clauses = buildLogFilterClauses({ filters: criteria.filters, fields });
  clauses.push({
    range: {
      [LOG_TIMESTAMP_FIELD]: {
        gte: criteria.from.toISOString(),
        lte: criteria.to.toISOString(),
        format: 'strict_date_optional_time',
      },
    },
  });

  return {
    index,
    query: { bool: { filter: clauses } },
    sort: buildLogSort(fields),
    size: criteria.limit + 1,
    ...(criteria.after !== null && { search_after: criteria.after }),
    _source: { includes: [...LOG_SUMMARY_SOURCE_FIELDS] },
    track_total_hits: false,
    timeout: `${timeoutMs}ms`,
    allow_partial_search_results: false,
    ignore_unavailable: true,
    allow_no_indices: true,
  };
}

/**
 * The `_search` request of one record by its document id, over the log index pattern only — so
 * an id can never open a document of another index. The Keycloak session id is not fetched.
 *
 * @param args.id - The document id from a search result.
 * @param args.index - The log index pattern.
 * @param args.timeoutMs - `GATEWAY_ELASTICSEARCH_TIMEOUT_MS`.
 * @returns The request for `client.search`.
 *
 * @example
 * buildLogByIdRequest({ id: 'pX3-PZIBm5d0kPqVQ1aZ', index: 'nest_infra_gateway-*', timeoutMs: 5000 });
 * // { index: 'nest_infra_gateway-*', query: { ids: { values: ['pX3-PZIBm5d0kPqVQ1aZ'] } }, size: 1, ... }
 */
export function buildLogByIdRequest(args: {
  id: string;
  index: string;
  timeoutMs: number;
}): estypes.SearchRequest {
  return {
    index: args.index,
    query: { ids: { values: [args.id] } },
    size: 1,
    _source: { excludes: ['auth.sessionState'] },
    track_total_hits: false,
    timeout: `${args.timeoutMs}ms`,
    allow_partial_search_results: false,
    ignore_unavailable: true,
    allow_no_indices: true,
  };
}
