import {
  LogEntryDetail,
  LogEntrySummary,
} from '../../domain/log-entry';
import {
  LogSearchCriteria,
  LogSortValue,
} from '../../domain/log-search-criteria';

/** DI token of the store the api logs are searched in. */
export const LOG_SEARCH_GATEWAY = 'LogSearchGateway';

/**
 * One page read from the log store: at most `criteria.limit` records, newest first, and the sort
 * values of the last one when more records follow.
 *
 * @example
 * const result: LogSearchResult = { items: [summary], nextSort: ['2026-10-07T10:32:11.123Z', 'req-1'] };
 */
export interface LogSearchResult {
  items: LogEntrySummary[];
  /** Null on the last page. */
  nextSort: LogSortValue[] | null;
}

/**
 * Where the api logs shipped through Fluent Bit are read back from. The steps of the log-search
 * workflows see only this port; the Elasticsearch adapter is the one implementation.
 *
 * Every infrastructure failure comes out as a `LogSearchException` with its own devKey
 * (unreachable, timeout, error answer, malformed answer, not configured) — never as the store's
 * own error, which could carry its url or credentials.
 *
 * @example
 * const page = await gateway.search({
 *   filters: { traceId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33' },
 *   from: new Date('2026-09-06T10:00:00.000Z'),
 *   to: new Date('2026-10-07T10:00:00.000Z'),
 *   limit: 100,
 *   after: null,
 * });
 * const entry = await gateway.findById('pX3-PZIBm5d0kPqVQ1aZ'); // null when there is none
 */
export interface ILogSearchGateway {
  /**
   * @throws LogSearchException on any store failure.
   */
  search(criteria: LogSearchCriteria): Promise<LogSearchResult>;

  /**
   * @returns The record, or null when no record has this id.
   * @throws LogSearchException on any store failure.
   */
  findById(id: string): Promise<LogEntryDetail | null>;
}
