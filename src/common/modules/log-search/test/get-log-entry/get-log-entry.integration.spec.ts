import { LogSearchErrorCode } from '../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../exceptions/log-search.exception';
import {
  devKeyOf,
  makeContext,
  makeDetail,
} from '../helpers';

describe('GetLogEntry — integration (real compiler, executor, workflow and step)', () => {
  it('opens the record the store has under the id', async () => {
    const ctx = makeContext();
    ctx.gateway.entries.set('doc-1', makeDetail());

    await expect(ctx.getLogEntry.execute({ id: 'doc-1' })).resolves.toEqual(
      makeDetail(),
    );
    expect(ctx.gateway.lookups).toEqual(['doc-1']);
  });

  it('an unknown id → LOG_1001 through the executor', async () => {
    const ctx = makeContext();

    await expect(
      devKeyOf(ctx.getLogEntry.execute({ id: 'missing' })),
    ).resolves.toBe('LOG_1001');
  });

  it('a store failure keeps its devKey through the executor', async () => {
    const ctx = makeContext();
    ctx.gateway.failFind = new LogSearchException({
      devKey: LogSearchErrorCode.LOG_1005,
    });

    await expect(
      devKeyOf(ctx.getLogEntry.execute({ id: 'doc-1' })),
    ).resolves.toBe('LOG_1005');
  });
});
