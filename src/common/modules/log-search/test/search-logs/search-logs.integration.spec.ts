import { LogLevelFilter } from '../../domain/log-search-criteria';
import { decodeLogSearchCursor } from '../../domain/log-search-cursor';
import { LogSearchErrorCode } from '../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../exceptions/log-search.exception';
import {
  devKeyOf,
  makeConfig,
  makeContext,
  makeSummary,
  NOW,
} from '../helpers';

describe('SearchLogs — integration (real compiler, executor, workflow and steps)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('a traceId search reaches the store with the whole allowed window and the default page size', async () => {
    const ctx = makeContext();
    ctx.gateway.searchResult = { items: [makeSummary()], nextSort: null };

    const result = await ctx.searchLogs.execute({
      filters: { traceId: 'trace-1' },
    });

    expect(ctx.gateway.searches).toHaveLength(1);
    expect(ctx.gateway.searches[0]).toMatchObject({
      filters: { traceId: 'trace-1' },
      limit: 100,
      after: null,
    });
    expect(result).toEqual({
      items: [makeSummary()],
      pagination: {
        hasMore: false,
        nextCursor: null,
        limit: 100,
        from: '2026-09-06T12:00:00.000Z',
        to: '2026-10-07T12:00:00.000Z',
      },
    });
  });

  it('combined filters reach the store together', async () => {
    const ctx = makeContext();

    await ctx.searchLogs.execute({
      filters: {
        service: 'gateway',
        level: LogLevelFilter.ERROR,
        statusCode: 500,
        search: 'RabbitMQ',
      },
      from: '2026-10-07T00:00:00Z',
      to: '2026-10-07T23:59:59Z',
    });

    expect(ctx.gateway.searches[0].filters).toEqual({
      service: 'gateway',
      level: 'error',
      statusCode: 500,
      search: 'RabbitMQ',
    });
  });

  it('pages: the next cursor of one page continues the next search', async () => {
    const ctx = makeContext();
    ctx.gateway.searchResult = {
      items: [makeSummary({ id: 'a' })],
      nextSort: ['2026-10-07T10:00:00.000Z', 'req-a'],
    };

    const first = await ctx.searchLogs.execute({ filters: {}, limit: 1 });
    ctx.gateway.searchResult = {
      items: [makeSummary({ id: 'b' })],
      nextSort: null,
    };
    const second = await ctx.searchLogs.execute({
      filters: {},
      limit: 1,
      cursor: first.pagination.nextCursor ?? undefined,
    });

    expect(first.pagination.hasMore).toBe(true);
    expect(decodeLogSearchCursor(first.pagination.nextCursor ?? '')).toEqual([
      '2026-10-07T10:00:00.000Z',
      'req-a',
    ]);
    expect(ctx.gateway.searches[1].after).toEqual([
      '2026-10-07T10:00:00.000Z',
      'req-a',
    ]);
    expect(second.pagination).toMatchObject({
      hasMore: false,
      nextCursor: null,
    });
  });

  it.each([
    [
      'from after to',
      { from: '2026-10-07T10:00:00Z', to: '2026-10-07T09:00:00Z' },
      'LOG_1008',
    ],
    [
      'a window too wide',
      { from: '2026-01-01T00:00:00Z', to: '2026-10-07T00:00:00Z' },
      'LOG_1009',
    ],
    ['a page above the maximum', { limit: 500 }, 'LOG_1010'],
    ['a forged cursor', { cursor: 'abc' }, 'LOG_1011'],
    ['an impossible from', { from: '2026-02-30T00:00:00Z' }, 'LOG_1012'],
    ['an impossible to', { to: '2026-02-30T00:00:00Z' }, 'LOG_1013'],
  ])(
    '%s is refused before the store is called (%s)',
    async (_label, input, code) => {
      const ctx = makeContext();

      await expect(
        devKeyOf(ctx.searchLogs.execute({ filters: {}, ...input })),
      ).resolves.toBe(code);
      expect(ctx.gateway.searches).toEqual([]);
    },
  );

  it('a store failure keeps its devKey through the executor', async () => {
    const ctx = makeContext();
    ctx.gateway.failSearch = new LogSearchException({
      devKey: LogSearchErrorCode.LOG_1005,
    });

    await expect(
      devKeyOf(ctx.searchLogs.execute({ filters: {} })),
    ).resolves.toBe('LOG_1005');
  });

  it('follows the configured page size', async () => {
    const ctx = makeContext(
      makeConfig({ GATEWAY_ELASTICSEARCH_MAX_RESULTS: 20 }),
    );

    const result = await ctx.searchLogs.execute({ filters: {} });

    expect(result.pagination.limit).toBe(20);
    expect(ctx.gateway.searches[0].limit).toBe(20);
  });
});
