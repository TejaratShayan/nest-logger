import {
  makeContext,
  makeDetail,
} from '../helpers';

describe('GetLogEntry — Concurrency', () => {
  it('10 parallel lookups of distinct ids each receive only their own record', async () => {
    const ctx = makeContext();
    for (let i = 0; i < 10; i++) {
      ctx.gateway.entries.set(
        `doc-${i}`,
        makeDetail({ id: `doc-${i}`, traceId: `trace-${i}` }),
      );
    }

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        ctx.getLogEntry.execute({ id: `doc-${i}` }),
      ),
    );

    results.forEach((result, i) => {
      expect(result).toEqual(
        makeDetail({ id: `doc-${i}`, traceId: `trace-${i}` }),
      );
    });
    expect([...ctx.gateway.lookups].sort()).toEqual(
      Array.from({ length: 10 }, (_, i) => `doc-${i}`).sort(),
    );
  });

  it('one missing id does not break the parallel ones', async () => {
    const ctx = makeContext();
    for (let i = 0; i < 9; i++) {
      ctx.gateway.entries.set(`doc-${i}`, makeDetail({ id: `doc-${i}` }));
    }
    const ids = [...Array.from({ length: 9 }, (_, i) => `doc-${i}`), 'gone'];

    const results = await Promise.allSettled(
      ids.map((id) => ctx.getLogEntry.execute({ id })),
    );

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(9);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });
});
