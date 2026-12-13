import { GetLogEntryState } from '../../../application/get-log-entry/get-log-entry.types';
import { FetchLogEntryStep } from '../../../application/get-log-entry/steps/fetch-log-entry.step';
import { LogSearchErrorCode } from '../../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../../exceptions/log-search.exception';
import {
  devKeyOf,
  FakeLogSearchGateway,
  makeDetail,
} from '../../helpers';
import {
  ExecutionBoundary,
  StepCapability,
} from '@nest-infra/workflow';

describe('FetchLogEntryStep', () => {
  let gateway: FakeLogSearchGateway;
  let step: FetchLogEntryStep;

  beforeEach(() => {
    gateway = new FakeLogSearchGateway();
    step = new FetchLogEntryStep(gateway);
  });

  it('declares an External step that holds no transaction', () => {
    expect(step.metadata).toMatchObject({
      key: 'fetch-log-entry',
      capability: StepCapability.External,
      boundary: ExecutionBoundary.NoTransaction,
    });
  });

  it('writes the record the store has under the id', async () => {
    gateway.entries.set('doc-1', makeDetail());
    const state: GetLogEntryState = {};

    await step.execute({ id: 'doc-1' }, state);

    expect(gateway.lookups).toEqual(['doc-1']);
    expect(state.entry).toEqual(makeDetail());
  });

  it('an unknown id → LOG_1001 and no entry', async () => {
    const state: GetLogEntryState = {};

    await expect(
      devKeyOf(step.execute({ id: 'missing' }, state)),
    ).resolves.toBe('LOG_1001');
    expect(state.entry).toBeUndefined();
  });

  it('passes a store refusal on unchanged', async () => {
    const refusal = new LogSearchException({
      devKey: LogSearchErrorCode.LOG_1006,
    });
    gateway.failFind = refusal;

    await expect(step.execute({ id: 'doc-1' }, {})).rejects.toBe(refusal);
  });

  it('leaves the request unchanged', async () => {
    gateway.entries.set('doc-1', makeDetail());
    const request = { id: 'doc-1' };

    await step.execute(request, {});

    expect(request).toEqual({ id: 'doc-1' });
  });
});
