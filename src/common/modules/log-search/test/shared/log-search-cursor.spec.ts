import {
  decodeLogSearchCursor,
  encodeLogSearchCursor,
} from '../../domain/log-search-cursor';

function rawCursor(payload: unknown): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

describe('log search cursor', () => {
  it('round-trips the sort values of a page', () => {
    const sort = ['2026-10-07T10:32:11.123Z', 'req-1'];

    expect(decodeLogSearchCursor(encodeLogSearchCursor(sort))).toEqual(sort);
  });

  it('round-trips a numeric and a null tie-breaker', () => {
    expect(
      decodeLogSearchCursor(encodeLogSearchCursor([1791369131123, null])),
    ).toEqual([1791369131123, null]);
  });

  it('is url-safe base64', () => {
    const cursor = encodeLogSearchCursor(['2026-10-07T10:32:11.123Z', 'a/b+c']);

    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([
    ['not base64 JSON', '%%%'],
    ['plain text', Buffer.from('hello').toString('base64url')],
    ['a JSON array', rawCursor(['2026-10-07T10:32:11.123Z'])],
    ['JSON null', rawCursor(null)],
    ['another version', rawCursor({ v: 2, s: ['2026-10-07T10:32:11.123Z'] })],
    ['no version', rawCursor({ s: ['2026-10-07T10:32:11.123Z'] })],
    ['sort not a list', rawCursor({ v: 1, s: '2026-10-07' })],
    ['no sort values', rawCursor({ v: 1, s: [] })],
    ['too many sort values', rawCursor({ v: 1, s: ['a', 'b', 'c'] })],
    ['an object sort value', rawCursor({ v: 1, s: ['a', { $gt: 1 }] })],
    ['a boolean sort value', rawCursor({ v: 1, s: ['a', true] })],
    ['a null timestamp', rawCursor({ v: 1, s: [null, 'req-1'] })],
    ['an oversized value', rawCursor({ v: 1, s: ['x'.repeat(257)] })],
  ])('refuses %s', (_label, cursor) => {
    expect(decodeLogSearchCursor(cursor)).toBeNull();
  });
});
