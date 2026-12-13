import { Injectable } from '@nestjs/common';
import {
  GetLogEntryInput,
  GetLogEntryState,
} from './get-log-entry.types';
import { FetchLogEntryStep } from './steps/fetch-log-entry.step';
import { WorkflowDefinition } from '@nest-infra/workflow';

/**
 * get-log-entry: read one api log record by id. No database access.
 *
 * @example
 * compiler.register(new GetLogEntryWorkflow(fetchStep));
 * const plan = compiler.compile<GetLogEntryInput, GetLogEntryState>('get-log-entry');
 */
@Injectable()
export class GetLogEntryWorkflow implements WorkflowDefinition<
  GetLogEntryInput,
  GetLogEntryState
> {
  readonly key = 'get-log-entry';
  readonly steps;

  constructor(fetchEntry: FetchLogEntryStep) {
    this.steps = [fetchEntry];
  }

  /** @returns A fresh, empty state for one execution. */
  createInitialState(): GetLogEntryState {
    return {};
  }
}
