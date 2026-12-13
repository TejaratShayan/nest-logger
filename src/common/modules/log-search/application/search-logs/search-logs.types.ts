import { LogEntrySummary } from '../../domain/log-entry';
import {
  LogSearchCriteria,
  LogSearchFilters,
  LogSearchPage,
} from '../../domain/log-search-criteria';

/**
 * What `gateway_searchLogs` hands the use case: the filters as given and the raw window, page size
 * and cursor. Nothing is defaulted yet; `ResolveLogSearchCriteriaStep` does that.
 *
 * @example
 * const input: SearchLogsInput = {
 *   filters: { traceId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33' },
 *   from: '2026-10-07T00:00:00Z',
 *   to: '2026-10-07T23:59:59Z',
 *   limit: 50,
 * };
 */
export interface SearchLogsInput {
  filters: LogSearchFilters;
  /** ISO 8601; defaults to `to` minus the default window. */
  from?: string;
  /** ISO 8601; defaults to now. */
  to?: string;
  /** Defaults to, and may not exceed, `GATEWAY_ELASTICSEARCH_MAX_RESULTS`. */
  limit?: number;
  /** The `nextCursor` of the previous page. */
  cursor?: string;
}

/**
 * The search-logs workflow's state: the resolved criteria, then the page read with them.
 */
export interface SearchLogsState {
  criteria?: LogSearchCriteria;
  page?: LogSearchPage;
}

/**
 * What the panel gets back: the page's records and how to continue. `from`, `to` and `limit` are
 * the values the search actually used, so the panel can show a defaulted window.
 *
 * @example
 * const result: SearchLogsResult = {
 *   items: [summary],
 *   pagination: {
 *     hasMore: true,
 *     nextCursor: 'eyJ2IjoxLCJzIjpbIjIwMjYt…',
 *     limit: 50,
 *     from: '2026-10-07T00:00:00.000Z',
 *     to: '2026-10-07T23:59:59.000Z',
 *   },
 * };
 */
export interface SearchLogsResult {
  items: LogEntrySummary[];
  pagination: {
    hasMore: boolean;
    nextCursor: string | null;
    limit: number;
    from: string;
    to: string;
  };
}
