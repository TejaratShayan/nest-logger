import {
  SearchLogsInput,
  SearchLogsState,
} from '../../../application/search-logs/search-logs.types';
import { ResolveLogSearchCriteriaStep } from '../../../application/search-logs/steps/resolve-log-search-criteria.step';
import { LogLevelFilter } from '../../../domain/log-search-criteria';
import { encodeLogSearchCursor } from '../../../domain/log-search-cursor';
import {
  devKeyOf,
  makeConfig,
  NOW,
} from '../../helpers';
import {
  ExecutionBoundary,
  StepCapability,
} from '@nest-infra/workflow';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('ResolveLogSearchCriteriaStep', () => {
  let step: ResolveLogSearchCriteriaStep;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    step = new ResolveLogSearchCriteriaStep(
      makeConfig({
        GATEWAY_ELASTICSEARCH_MAX_RESULTS: 100,
        GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS: 31,
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function run(input: SearchLogsInput): Promise<SearchLogsState> {
    const state: SearchLogsState = {};
    await step.execute(input, state);
    return state;
  }

  it('declares a Validate step that holds no transaction', () => {
    expect(step.metadata).toMatchObject({
      key: 'resolve-log-search-criteria',
      capability: StepCapability.Validate,
      boundary: ExecutionBoundary.NoTransaction,
    });
  });

  describe('time window', () => {
    it('uses the given from and to', async () => {
      const state = await run({
        filters: {},
        from: '2026-10-07T00:00:00Z',
        to: '2026-10-07T23:59:59Z',
      });

      expect(state.criteria?.from.toISOString()).toBe(
        '2026-10-07T00:00:00.000Z',
      );
      expect(state.criteria?.to.toISOString()).toBe('2026-10-07T23:59:59.000Z');
    });

    it('accepts an offset and normalises it to UTC', async () => {
      const state = await run({
        filters: {},
        from: '2026-10-07T03:30:00+03:30',
        to: '2026-10-07T10:00:00+03:30',
      });

      expect(state.criteria?.from.toISOString()).toBe(
        '2026-10-07T00:00:00.000Z',
      );
    });

    it('defaults to the last day without from, to or identifier', async () => {
      const state = await run({ filters: { level: LogLevelFilter.ERROR } });

      expect(state.criteria?.to).toEqual(NOW);
      expect(state.criteria?.from).toEqual(new Date(NOW.getTime() - DAY_MS));
    });

    it.each([
      ['traceId', { traceId: 'trace-1' }],
      ['requestId', { requestId: 'req-1' }],
      ['correlationId', { correlationId: 'corr-1' }],
    ])('searches the whole allowed window for a %s', async (_name, filters) => {
      const state = await run({ filters });

      expect(state.criteria?.from).toEqual(
        new Date(NOW.getTime() - 31 * DAY_MS),
      );
      expect(state.criteria?.to).toEqual(NOW);
    });

    it('defaults from relative to a given to', async () => {
      const state = await run({ filters: {}, to: '2026-10-01T00:00:00Z' });

      expect(state.criteria?.from.toISOString()).toBe(
        '2026-09-30T00:00:00.000Z',
      );
    });

    it('never defaults wider than the allowed window', async () => {
      const narrow = new ResolveLogSearchCriteriaStep(
        makeConfig({ GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS: 1 }),
      );
      const state: SearchLogsState = {};

      await narrow.execute({ filters: {} }, state);

      expect(
        state.criteria!.to.getTime() - state.criteria!.from.getTime(),
      ).toBe(DAY_MS);
    });

    it('accepts from equal to to', async () => {
      const state = await run({
        filters: {},
        from: '2026-10-07T10:00:00Z',
        to: '2026-10-07T10:00:00Z',
      });

      expect(state.criteria?.from).toEqual(state.criteria?.to);
    });

    it('accepts exactly the maximum window', async () => {
      await expect(
        run({
          filters: {},
          from: '2026-09-06T00:00:00Z',
          to: '2026-10-07T00:00:00Z',
        }),
      ).resolves.toHaveProperty('criteria');
    });

    it('from after to → LOG_1008', async () => {
      await expect(
        devKeyOf(
          run({
            filters: {},
            from: '2026-10-07T10:00:01Z',
            to: '2026-10-07T10:00:00Z',
          }),
        ),
      ).resolves.toBe('LOG_1008');
    });

    it('a from in the future with no to → LOG_1008', async () => {
      await expect(
        devKeyOf(run({ filters: {}, from: '2026-10-08T00:00:00Z' })),
      ).resolves.toBe('LOG_1008');
    });

    it('a window wider than GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS → LOG_1009', async () => {
      await expect(
        devKeyOf(
          run({
            filters: {},
            from: '2026-09-05T23:59:59Z',
            to: '2026-10-07T00:00:00Z',
          }),
        ),
      ).resolves.toBe('LOG_1009');
    });

    it('a from older than the window with no to → LOG_1009', async () => {
      await expect(
        devKeyOf(run({ filters: {}, from: '2025-01-01T00:00:00Z' })),
      ).resolves.toBe('LOG_1009');
    });

    it.each(['2026-02-30T00:00:00Z', '2026-02-30', 'tomorrow'])(
      'a from that is not a real instant (%s) → LOG_1012',
      async (from) => {
        await expect(devKeyOf(run({ filters: {}, from }))).resolves.toBe(
          'LOG_1012',
        );
      },
    );

    it.each(['2026-04-31T00:00:00Z', 'now'])(
      'a to that is not a real instant (%s) → LOG_1013',
      async (to) => {
        await expect(devKeyOf(run({ filters: {}, to }))).resolves.toBe(
          'LOG_1013',
        );
      },
    );
  });

  describe('page size', () => {
    it('defaults to GATEWAY_ELASTICSEARCH_MAX_RESULTS', async () => {
      expect((await run({ filters: {} })).criteria?.limit).toBe(100);
    });

    it('keeps a smaller limit', async () => {
      expect((await run({ filters: {}, limit: 25 })).criteria?.limit).toBe(25);
    });

    it('accepts exactly the maximum', async () => {
      expect((await run({ filters: {}, limit: 100 })).criteria?.limit).toBe(
        100,
      );
    });

    it('a page size above the maximum → LOG_1010', async () => {
      await expect(devKeyOf(run({ filters: {}, limit: 101 }))).resolves.toBe(
        'LOG_1010',
      );
    });

    it('follows a lower configured maximum', async () => {
      const small = new ResolveLogSearchCriteriaStep(
        makeConfig({ GATEWAY_ELASTICSEARCH_MAX_RESULTS: 10 }),
      );

      await expect(
        devKeyOf(small.execute({ filters: {}, limit: 11 }, {})),
      ).resolves.toBe('LOG_1010');
    });
  });

  describe('cursor', () => {
    it('no cursor → first page', async () => {
      expect((await run({ filters: {} })).criteria?.after).toBeNull();
    });

    it('decodes a cursor this API produced', async () => {
      const cursor = encodeLogSearchCursor([
        '2026-10-07T10:00:00.000Z',
        'req-1',
      ]);

      expect((await run({ filters: {}, cursor })).criteria?.after).toEqual([
        '2026-10-07T10:00:00.000Z',
        'req-1',
      ]);
    });

    it('a cursor this API did not produce → LOG_1011', async () => {
      await expect(
        devKeyOf(run({ filters: {}, cursor: 'forged' })),
      ).resolves.toBe('LOG_1011');
    });
  });

  it('copies the filters into the criteria and leaves the request unchanged', async () => {
    const request: SearchLogsInput = {
      filters: { service: 'gateway', statusCode: 500 },
      from: '2026-10-07T00:00:00Z',
    };
    const snapshot = structuredClone(request);
    const state = await run(request);

    expect(state.criteria?.filters).toEqual({
      service: 'gateway',
      statusCode: 500,
    });
    expect(state.criteria?.filters).not.toBe(request.filters);
    expect(request).toEqual(snapshot);
  });

  it('keeps unrelated state', async () => {
    const page = { items: [], hasMore: false, nextCursor: null };
    const state: SearchLogsState = { page };

    await step.execute({ filters: {} }, state);

    expect(state.page).toBe(page);
  });

  it('writes no criteria when it refuses', async () => {
    const state: SearchLogsState = {};

    await expect(
      step.execute({ filters: {}, limit: 1000 }, state),
    ).rejects.toThrow();

    expect(state.criteria).toBeUndefined();
  });
});
