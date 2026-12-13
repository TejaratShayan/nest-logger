import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  SearchLogsInput,
  SearchLogsState,
} from '../search-logs.types';
import { LogSearchFilters } from '../../../domain/log-search-criteria';
import { decodeLogSearchCursor } from '../../../domain/log-search-cursor';
import { LogSearchErrorCode } from '../../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../../exceptions/log-search.exception';
import {
  ExecutionBoundary,
  StepCapability,
  WorkflowStep,
  WorkflowStepMetadata,
} from '@nest-infra/workflow';
import { isISO8601 } from 'class-validator';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The window searched when the caller gives no `from` and no identifier: the last day. */
export const DEFAULT_LOG_SEARCH_WINDOW_MS = DAY_MS;

/**
 * Parses an ISO 8601 instant strictly: a date the calendar does not have (2026-02-30) is refused
 * instead of rolling over to March, which `new Date()` alone would do.
 *
 * @throws LogSearchException with the given devKey when the value is not a real instant.
 */
function parseInstant(args: {
  value: string;
  devKey: LogSearchErrorCode;
}): Date {
  const instant = new Date(args.value);
  if (
    !isISO8601(args.value, { strict: true }) ||
    Number.isNaN(instant.getTime())
  ) {
    throw new LogSearchException({ devKey: args.devKey });
  }
  return instant;
}

/** True when the search pins one request, so the whole allowed window is cheap to search. */
function hasIdentifier(filters: LogSearchFilters): boolean {
  return (
    filters.traceId !== undefined ||
    filters.requestId !== undefined ||
    filters.correlationId !== undefined
  );
}

/**
 * First step of search-logs: turns the raw input into criteria the gateway can run as is, and
 * refuses what would make the search unbounded or meaningless.
 *
 * - `to` defaults to now. `from` defaults to `to` minus one day, or minus the whole allowed window
 *   when a `traceId` / `requestId` / `correlationId` is given (the id a user reports may be days
 *   old, and an id lookup is cheap).
 * - `from` after `to` → `LOG_1008`; a window wider than `GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS`
 *   → `LOG_1009`; a calendar date that does not exist → `LOG_1012` / `LOG_1013`.
 * - `limit` defaults to `GATEWAY_ELASTICSEARCH_MAX_RESULTS` and may not exceed it → `LOG_1010`.
 * - a cursor this API did not produce → `LOG_1011`.
 *
 * It reads no database, so it runs with no transaction (`NoTransaction`): a log search must keep
 * working when Postgres is the thing being investigated.
 *
 * @example
 * await step.execute({ filters: { traceId: 'abc-1' } }, state);
 * // state.criteria → { filters: { traceId: 'abc-1' }, from: now − 31 days, to: now, limit: 100, after: null }
 */
@Injectable()
export class ResolveLogSearchCriteriaStep implements WorkflowStep<
  string,
  SearchLogsInput,
  SearchLogsState
> {
  readonly metadata: WorkflowStepMetadata<string> = {
    version: 1,
    key: 'resolve-log-search-criteria',
    name: 'Resolve Log Search Criteria',
    description:
      'Defaults and bounds the time window, page size and cursor of a log search',
    capability: StepCapability.Validate,
    boundary: ExecutionBoundary.NoTransaction,
  };

  private readonly maxResults: number;
  private readonly maxRangeMs: number;

  /**
   * @param config - Supplies `GATEWAY_ELASTICSEARCH_MAX_RESULTS` and
   *   `GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS`.
   */
  constructor(config: ConfigService) {
    this.maxResults = config.get<number>(
      'GATEWAY_ELASTICSEARCH_MAX_RESULTS',
      100,
    );
    this.maxRangeMs =
      config.get<number>('GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS', 31) * DAY_MS;
  }

  /**
   * @throws LogSearchException `LOG_1008`–`LOG_1013` as listed on the class.
   */
  async execute(
    request: Readonly<SearchLogsInput>,
    state: SearchLogsState,
  ): Promise<void> {
    const to =
      request.to !== undefined
        ? parseInstant({
            value: request.to,
            devKey: LogSearchErrorCode.LOG_1013,
          })
        : new Date();
    const from =
      request.from !== undefined
        ? parseInstant({
            value: request.from,
            devKey: LogSearchErrorCode.LOG_1012,
          })
        : new Date(to.getTime() - this.defaultWindowMs(request.filters));

    if (from.getTime() > to.getTime()) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1008 });
    }
    if (to.getTime() - from.getTime() > this.maxRangeMs) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1009 });
    }

    const limit = request.limit ?? this.maxResults;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > this.maxResults) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1010 });
    }

    const after =
      request.cursor !== undefined
        ? decodeLogSearchCursor(request.cursor)
        : null;
    if (request.cursor !== undefined && after === null) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1011 });
    }

    state.criteria = {
      filters: { ...request.filters },
      from,
      to,
      limit,
      after,
    };
  }

  private defaultWindowMs(filters: Readonly<LogSearchFilters>): number {
    return hasIdentifier(filters)
      ? this.maxRangeMs
      : Math.min(DEFAULT_LOG_SEARCH_WINDOW_MS, this.maxRangeMs);
  }
}
