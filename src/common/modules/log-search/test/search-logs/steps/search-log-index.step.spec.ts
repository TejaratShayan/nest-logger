import { SearchLogsState } from '../../../application/search-logs/search-logs.types';
import { SearchLogIndexStep } from '../../../application/search-logs/steps/search-log-index.step';
import { LogSearchCriteria } from '../../../domain/log-search-criteria';
import { decodeLogSearchCursor } from '../../../domain/log-search-cursor';
import { LogSearchErrorCode } from '../../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../../exceptions/log-search.exception';
import {
  devKeyOf,
  FakeLogSearchGateway,
  makeSummary,
} from '../../helpers';
import {
  ExecutionBoundary,
  StepCapability,
} from '@nest-infra/workflow';

function criteria(): LogSearchCriteria {
  return {
    filters: { traceId: 'trace-1' },
    from: new Date('2026-10-07T00:00:00.000Z'),
    to: new Date('2026-10-07T23:59:59.000Z'),
    limit: 2,
    after: null,
  };
}

describe('SearchLogIndexStep', () => {
  let gateway: FakeLogSearchGateway;
  let step: SearchLogIndexStep;

  beforeEach(() => {
    gateway = new FakeLogSearchGateway();
    step = new SearchLogIndexStep(gateway);
  });

  it('declares an External step that holds no transaction', () => {
    expect(step.metadata).toMatchObject({
      key: 'search-log-index',
      capability: StepCapability.External,
      boundary: ExecutionBoundary.NoTransaction,
    });
  });

  it('runs the criteria and writes the last page without a cursor', async () => {
    gateway.searchResult = { items: [makeSummary()], nextSort: null };
    const state: SearchLogsState = { criteria: criteria() };

    await step.execute({ filters: {} }, state);

    expect(gateway.searches).toEqual([criteria()]);
    expect(state.page).toEqual({
      items: [makeSummary()],
      hasMore: false,
      nextCursor: null,
    });
  });

  it('turns the next sort values into an opaque cursor', async () => {
    gateway.searchResult = {
      items: [makeSummary({ id: 'a' }), makeSummary({ id: 'b' })],
      nextSort: ['2026-10-07T10:00:00.000Z', 'req-2'],
    };
    const state: SearchLogsState = { criteria: criteria() };

    await step.execute({ filters: {} }, state);

    expect(state.page?.hasMore).toBe(true);
    expect(decodeLogSearchCursor(state.page?.nextCursor ?? '')).toEqual([
      '2026-10-07T10:00:00.000Z',
      'req-2',
    ]);
  });

  it('an empty page is not an error', async () => {
    const state: SearchLogsState = { criteria: criteria() };

    await step.execute({ filters: {} }, state);

    expect(state.page).toEqual({ items: [], hasMore: false, nextCursor: null });
  });

  it('without criteria → LOG_1015, and the store is not called', async () => {
    await expect(devKeyOf(step.execute({ filters: {} }, {}))).resolves.toBe(
      'LOG_1015',
    );
    expect(gateway.searches).toEqual([]);
  });

  it('passes a store refusal on unchanged and writes no page', async () => {
    const refusal = new LogSearchException({
      devKey: LogSearchErrorCode.LOG_1005,
    });
    gateway.failSearch = refusal;
    const state: SearchLogsState = { criteria: criteria() };

    await expect(step.execute({ filters: {} }, state)).rejects.toBe(refusal);
    expect(state.page).toBeUndefined();
  });

  it('keeps the criteria and leaves the request unchanged', async () => {
    const request = { filters: { traceId: 'trace-1' } };
    const snapshot = structuredClone(request);
    const given = criteria();
    const state: SearchLogsState = { criteria: given };

    await step.execute(request, state);

    expect(state.criteria).toBe(given);
    expect(request).toEqual(snapshot);
  });
});
