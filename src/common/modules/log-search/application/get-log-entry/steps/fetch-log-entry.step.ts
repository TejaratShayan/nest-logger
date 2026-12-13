import { Inject, Injectable } from '@nestjs/common';
import {
  GetLogEntryInput,
  GetLogEntryState,
} from '../get-log-entry.types';
import {
  ILogSearchGateway,
  LOG_SEARCH_GATEWAY,
} from '../../ports/log-search.gateway';
import { LogSearchErrorCode } from '../../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../../exceptions/log-search.exception';
import {
  ExecutionBoundary,
  StepCapability,
  WorkflowStep,
  WorkflowStepMetadata,
} from '@nest-infra/workflow';

/**
 * The one step of get-log-entry: reads a single record from the log store by its id and writes it
 * to `state.entry`. An id no record has is a 404 (`LOG_1001`).
 *
 * An outside call with no write, so `External` + `NoTransaction` and nothing to compensate.
 *
 * @example
 * await step.execute({ id: 'pX3-PZIBm5d0kPqVQ1aZ' }, state);
 * // state.entry → { id: 'pX3-PZIBm5d0kPqVQ1aZ', traceId: '…', requestBody: {…}, … }
 */
@Injectable()
export class FetchLogEntryStep implements WorkflowStep<
  string,
  GetLogEntryInput,
  GetLogEntryState
> {
  readonly metadata: WorkflowStepMetadata<string> = {
    version: 1,
    key: 'fetch-log-entry',
    name: 'Fetch Log Entry',
    description: 'Reads one api log record from the log store by id',
    capability: StepCapability.External,
    boundary: ExecutionBoundary.NoTransaction,
  };

  /**
   * @param gateway - The log store (Elasticsearch in production).
   */
  constructor(
    @Inject(LOG_SEARCH_GATEWAY)
    private readonly gateway: ILogSearchGateway,
  ) {}

  /**
   * @throws LogSearchException `LOG_1001` when no record has the id, and whatever
   *   `LogSearchException` the gateway throws for a store failure.
   */
  async execute(
    request: Readonly<GetLogEntryInput>,
    state: GetLogEntryState,
  ): Promise<void> {
    const entry = await this.gateway.findById(request.id);
    if (!entry) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1001 });
    }
    state.entry = entry;
  }
}
