import {
  GetLogEntryInput,
  GetLogEntryState,
} from '../../application/get-log-entry/get-log-entry.types';
import { GetLogEntryUseCase } from '../../application/get-log-entry/get-log-entry.usecase';
import {
  devKeyOf,
  makeDetail,
} from '../helpers';
import { WorkflowCompiler } from '@nest-infra/workflow';
import { WorkflowExecutor } from '@nest-infra/workflow';
import { WorkflowPlan } from '@nest-infra/workflow';
import type { Mock } from 'vitest';

function makePlan(): WorkflowPlan<GetLogEntryInput, GetLogEntryState> {
  return { key: 'get-log-entry', steps: [], createInitialState: () => ({}) };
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

describe('GetLogEntryUseCase', () => {
  let compiler: WorkflowCompiler;
  let executor: WorkflowExecutor;
  let useCase: GetLogEntryUseCase;

  beforeEach(() => {
    compiler = makeFakeCompiler();
    executor = makeFakeExecutor();
    useCase = new GetLogEntryUseCase(compiler, executor);
  });

  it('compiles get-log-entry, runs it with the input and maps every field of the record', async () => {
    const plan = makePlan();
    (compiler.compile as Mock).mockReturnValue(plan);
    const entry = makeDetail({ id: 'doc-9', statusCode: 404 });
    (executor.execute as Mock).mockResolvedValue({ entry });

    const result = await useCase.execute({ id: 'doc-9' });

    expect(compiler.compile).toHaveBeenCalledWith('get-log-entry');
    expect(executor.execute).toHaveBeenCalledWith(plan, { id: 'doc-9' });
    expect(result).toEqual(makeDetail({ id: 'doc-9', statusCode: 404 }));
    expect(result).not.toBe(entry);
  });

  it('a state without the record → LOG_1017', async () => {
    (compiler.compile as Mock).mockReturnValue(makePlan());
    (executor.execute as Mock).mockResolvedValue({});

    await expect(devKeyOf(useCase.execute({ id: 'doc-1' }))).resolves.toBe(
      'LOG_1017',
    );
  });

  it('passes a workflow failure on unchanged', async () => {
    const failure = new Error('step failed');
    (compiler.compile as Mock).mockReturnValue(makePlan());
    (executor.execute as Mock).mockRejectedValue(failure);

    await expect(useCase.execute({ id: 'doc-1' })).rejects.toBe(failure);
  });
});
