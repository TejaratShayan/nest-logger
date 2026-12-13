import {
  SearchLogsInput,
  SearchLogsState,
} from '../../application/search-logs/search-logs.types';
import { SearchLogsUseCase } from '../../application/search-logs/search-logs.usecase';
import {
  devKeyOf,
  makeSummary,
} from '../helpers';
import { WorkflowCompiler } from '@nest-infra/workflow';
import { WorkflowExecutor } from '@nest-infra/workflow';
import { WorkflowPlan } from '@nest-infra/workflow';
import type { Mock } from 'vitest';

function makePlan(): WorkflowPlan<SearchLogsInput, SearchLogsState> {
  return { key: 'search-logs', steps: [], createInitialState: () => ({}) };
}

function makeFakeCompiler(): WorkflowCompiler {
  return {
    register: vi.fn(),
    compile: vi.fn(),
    registry: new Map(),
  } as unknown as WorkflowCompiler;
}

function makeFakeExecutor(): WorkflowExecutor {
  return { execute: vi.fn() } as unknown as WorkflowExecutor;
}

describe('SearchLogsUseCase', () => {
  let compiler: WorkflowCompiler;
  let executor: WorkflowExecutor;
  let useCase: SearchLogsUseCase;

  beforeEach(() => {
    compiler = makeFakeCompiler();
    executor = makeFakeExecutor();
    useCase = new SearchLogsUseCase(compiler, executor);
  });

  it('compiles search-logs, runs it with the input and maps the page and the window', async () => {
    const plan = makePlan();
    (compiler.compile as Mock).mockReturnValue(plan);
    const state: SearchLogsState = {
      criteria: {
        filters: { traceId: 'trace-1' },
        from: new Date('2026-10-07T00:00:00.000Z'),
        to: new Date('2026-10-07T23:59:59.000Z'),
        limit: 50,
        after: null,
      },
      page: { items: [makeSummary()], hasMore: true, nextCursor: 'cursor-1' },
    };
    (executor.execute as Mock).mockResolvedValue(state);
    const input: SearchLogsInput = {
      filters: { traceId: 'trace-1' },
      limit: 50,
    };

    const result = await useCase.execute(input);

    expect(compiler.compile).toHaveBeenCalledWith('search-logs');
    expect(executor.execute).toHaveBeenCalledWith(plan, input);
    expect(result).toEqual({
      items: [makeSummary()],
      pagination: {
        hasMore: true,
        nextCursor: 'cursor-1',
        limit: 50,
        from: '2026-10-07T00:00:00.000Z',
        to: '2026-10-07T23:59:59.000Z',
      },
    });
  });

  it.each([
    [
      'no page',
      {
        criteria: {
          filters: {},
          from: new Date(),
          to: new Date(),
          limit: 1,
          after: null,
        },
      },
    ],
    ['no criteria', { page: { items: [], hasMore: false, nextCursor: null } }],
    ['nothing', {}],
  ])('a state with %s → LOG_1016', async (_label, state) => {
    (compiler.compile as Mock).mockReturnValue(makePlan());
    (executor.execute as Mock).mockResolvedValue(state);

    await expect(devKeyOf(useCase.execute({ filters: {} }))).resolves.toBe(
      'LOG_1016',
    );
  });

  it('passes a workflow failure on unchanged', async () => {
    const failure = new Error('step failed');
    (compiler.compile as Mock).mockReturnValue(makePlan());
    (executor.execute as Mock).mockRejectedValue(failure);

    await expect(useCase.execute({ filters: {} })).rejects.toBe(failure);
  });
});
