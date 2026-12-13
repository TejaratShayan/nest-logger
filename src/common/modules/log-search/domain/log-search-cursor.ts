import { LogSortValue } from './log-search-criteria';

/** Bumped when the cursor's content changes, so an old cursor is refused instead of misread. */
const CURSOR_VERSION = 1;

/** The most sort values a cursor may carry: the timestamp and the tie-breaker. */
const MAX_SORT_VALUES = 2;

/** The longest single string sort value accepted back from a caller. */
const MAX_SORT_VALUE_LENGTH = 256;

interface CursorPayload {
  v: number;
  s: LogSortValue[];
}

function isSortValue(value: unknown): value is LogSortValue {
  if (value === null) {
    return true;
  }
  if (typeof value === 'string') {
    return value.length <= MAX_SORT_VALUE_LENGTH;
  }
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Turns the sort values of a page's last record into the opaque `nextCursor` handed to the panel.
 *
 * The cursor is base64url JSON. It is opaque to the caller, and it carries only sort positions,
 * never a filter, so a cursor replayed with other filters just starts from that position.
 *
 * @param sort - The `sort` array Elasticsearch returned for the last record of the page.
 * @returns The cursor string.
 *
 * @example
 * encodeLogSearchCursor(['2026-10-07T10:32:11.123Z', '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33']);
 * // 'eyJ2IjoxLCJzIjpbIjIwMjYtMTAtMDdUMTA6MzI6MTEuMTIzWiIsIjhmM2E3YzFlLTViOWQtNGMyYS05ZTYxLTBkNGYyYjdhMWMzMyJdfQ'
 */
export function encodeLogSearchCursor(sort: LogSortValue[]): string {
  const payload: CursorPayload = { v: CURSOR_VERSION, s: sort };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/**
 * Reads a cursor back. Anything this API did not produce — bad base64, bad JSON, another version,
 * wrong value types, too many values — yields null instead of throwing, so the caller decides
 * how to refuse it.
 *
 * @param cursor - The `cursor` the panel sent.
 * @returns The sort values to continue after, or null when the cursor is not valid.
 *
 * @example
 * decodeLogSearchCursor(encodeLogSearchCursor(['2026-10-07T10:32:11.123Z', 'req-1']));
 * // ['2026-10-07T10:32:11.123Z', 'req-1']
 * decodeLogSearchCursor('not-a-cursor'); // null
 */
export function decodeLogSearchCursor(cursor: string): LogSortValue[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    // Documented result: an unreadable cursor is "not valid", which the caller refuses (LOG_1011).
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const payload = parsed as { v?: unknown; s?: unknown };
  if (payload.v !== CURSOR_VERSION || !Array.isArray(payload.s)) {
    return null;
  }

  const values: unknown[] = payload.s;
  if (values.length === 0 || values.length > MAX_SORT_VALUES) {
    return null;
  }
  if (!values.every(isSortValue)) {
    return null;
  }
  // The first value is the timestamp the page ended on; a cursor without one cannot be continued.
  if (values[0] === null) {
    return null;
  }
  return values.filter(isSortValue);
}
