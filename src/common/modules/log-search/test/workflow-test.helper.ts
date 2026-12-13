import { WorkflowExecutor, WorkflowLogger, WorkflowOutbox, WorkflowTransactionManager } from '@nest-infra/workflow';
export function makeExecutor(): WorkflowExecutor {
  const transactionManager: WorkflowTransactionManager = {
    runWithoutTransaction: <T>(fn: () => Promise<T>): Promise<T> => fn(),
    runInTransaction: <T>(fn: () => Promise<T>): Promise<T> => fn(),
  };
  const outbox: WorkflowOutbox = {
    enqueue: () => Promise.resolve({ id: 'msg' }),
    dispatchSync: (_message, handler) => handler(),
  };
  const logger: WorkflowLogger = {
    debug: () => undefined,
    log: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
  return new WorkflowExecutor(transactionManager, outbox, logger);
}
