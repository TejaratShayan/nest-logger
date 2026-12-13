import { LogEntrySummary } from './log-entry';

/**
 * The log levels a search can ask for. The values are what the record stores (lowercase); the
 * GraphQL names are the keys (`level: ERROR`).
 *
 * @example
 * LogLevelFilter.ERROR; // 'error'
 */
export enum LogLevelFilter {
  INFO = 'info',
  DEBUG = 'debug',
  WARN = 'warn',
  ERROR = 'error',
}

/**
 * Which kind of hop a record describes: an inbound REST request, an inbound GraphQL operation or
 * an outbound core call.
 *
 * @example
 * LogKindFilter.CORE; // 'CORE'
 */
export enum LogKindFilter {
  REST = 'REST',
  GRAPH = 'GRAPH',
  CORE = 'CORE',
  APP = 'APP',
  OPERATIONAL = 'OPERATIONAL',
}

/**
 * Whether the record is a request gateway received (`inbound`) or a call it made (`outbound`).
 *
 * @example
 * LogStreamFilter.OUTBOUND; // 'outbound'
 */
export enum LogStreamFilter {
  INBOUND = 'inbound',
  OUTBOUND = 'outbound',
  INTERNAL = 'internal',
}

/**
 * The methods a search can filter on, as Express and the core client record them. A GraphQL
 * operation is recorded with the method `GRAPHQL` (`createRequestLogPlugin`), not its HTTP verb.
 *
 * @example
 * LogHttpMethodFilter.POST; // 'POST'
 * LogHttpMethodFilter.GRAPHQL; // 'GRAPHQL'
 */
export enum LogHttpMethodFilter {
  GET = 'GET',
  POST = 'POST',
  PUT = 'PUT',
  PATCH = 'PATCH',
  DELETE = 'DELETE',
  HEAD = 'HEAD',
  OPTIONS = 'OPTIONS',
  GRAPHQL = 'GRAPHQL',
}

/**
 * The structured and free-text conditions of a log search. Every field is optional and every
 * given field must hold (AND). Identifier and enumeration fields match exactly; `path` matches a
 * phrase inside the url; `message` and `search` are full-text.
 *
 * @example
 * const filters: LogSearchFilters = {
 *   service: 'gateway',
 *   level: LogLevelFilter.ERROR,
 *   statusCode: 500,
 *   search: 'RabbitMQ',
 * };
 */
export interface LogSearchFilters {
  traceId?: string;
  requestId?: string;
  correlationId?: string;
  service?: string;
  environment?: string;
  level?: LogLevelFilter;
  kind?: LogKindFilter;
  stream?: LogStreamFilter;
  method?: LogHttpMethodFilter;
  path?: string;
  statusCode?: number;
  operation?: string;
  coreApp?: string;
  username?: string;
  productSlug?: string;
  chainSlug?: string;
  /** Full-text match on the record's error message (`http.error`). */
  message?: string;
  /** Full-text match on the error message, the url and the operation name. */
  search?: string;
}

/**
 * One value of the sort a page ended on: the formatted `@timestamp`, then the `requestId`
 * tie-breaker (null for a record without one).
 */
export type LogSortValue = string | number | null;

/**
 * A validated search, ready for the gateway: the filters, a closed time window that never exceeds
 * the configured maximum, a page size within the configured maximum and, for a next page, the sort
 * values the previous page ended on.
 *
 * @example
 * const criteria: LogSearchCriteria = {
 *   filters: { traceId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33' },
 *   from: new Date('2026-09-06T10:00:00.000Z'),
 *   to: new Date('2026-10-07T10:00:00.000Z'),
 *   limit: 100,
 *   after: null,
 * };
 */
export interface LogSearchCriteria {
  filters: LogSearchFilters;
  from: Date;
  to: Date;
  limit: number;
  after: LogSortValue[] | null;
}

/**
 * One page of matching records, newest first, with what the panel needs to ask for the next one.
 *
 * @example
 * const page: LogSearchPage = { items: [summary], hasMore: true, nextCursor: 'eyJ2IjoxLCJzIjpbIjIwMjYt…' };
 */
export interface LogSearchPage {
  items: LogEntrySummary[];
  hasMore: boolean;
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}
