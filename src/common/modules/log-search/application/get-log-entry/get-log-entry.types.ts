import { LogEntryDetail } from '../../domain/log-entry';

/**
 * Which record `gateway_logEntry` opens: the `id` a search result carried.
 *
 * @example
 * const input: GetLogEntryInput = { id: 'pX3-PZIBm5d0kPqVQ1aZ' };
 */
export interface GetLogEntryInput {
  id: string;
}

/** The get-log-entry workflow's state: the record once it was found. */
export interface GetLogEntryState {
  entry?: LogEntryDetail;
}

/** The record with everything the detail view shows (bodies masked). */
export type GetLogEntryResult = LogEntryDetail;
