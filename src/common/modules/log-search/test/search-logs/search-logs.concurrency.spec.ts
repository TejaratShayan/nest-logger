import { decodeLogSearchCursor } from '../../domain/log-search-cursor';
import {
  makeContext,
  makeSummary,
} from '../helpers';

describe('SearchLogs — Concurrency', () => {
  it('10 parallel searches with distinct trace ids each get only their own criteria and page', async () => {
    const ctx = makeContext();
    ctx.gateway.search = async (criteria) => {
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20));
      ctx.gateway.searches.push(criteria);
      const traceId = criteria.filters.traceId ?? 'none';
      return {
        items: [makeSummary({ id: `doc-${traceId}`, traceId })],
        nextSort: ['2026-10-07T10:00:00.000Z', traceId],
      };
    };

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        ctx.searchLogs.execute({
          filters: { traceId: `trace-${i}` },
          limit: 5 + i,
        }),
      ),
    );

    results.forEach((result, i) => {
      expect(result.items).toEqual([
        makeSummary({ id: `doc-trace-${i}`, traceId: `trace-${i}` }),
      ]);
      expect(result.pagination.limit).toBe(5 + i);
      expect(decodeLogSearchCursor(result.pagination.nextCursor ?? '')).toEqual(
        ['2026-10-07T10:00:00.000Z', `trace-${i}`],
      );
    });
    expect(ctx.gateway.searches.map((c) => c.filters.traceId).sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `trace-${i}`).sort(),
    );
  });

  it('one refused search does not disturb the parallel ones', async () => {
    const ctx = makeContext();

    const results = await Promise.allSettled([
      ...Array.from({ length: 9 }, (_, i) =>
        ctx.searchLogs.execute({ filters: { requestId: `req-${i}` } }),
      ),
      ctx.searchLogs.execute({ filters: {}, limit: 100000 }),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(9);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(ctx.gateway.searches).toHaveLength(9);
  });
});
