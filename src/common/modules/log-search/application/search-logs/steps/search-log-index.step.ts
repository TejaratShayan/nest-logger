import { Inject, Injectable } from '@nestjs/common';
import {
  ILogSearchGateway,
  LOG_SEARCH_GATEWAY,
} from '../../ports/log-search.gateway';
import {
  SearchLogsInput,
  SearchLogsState,
} from '../search-logs.types';
import { encodeLogSearchCursor } from '../../../domain/log-search-cursor';
import { LogSearchErrorCode } from '../../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../../exceptions/log-search.exception';
import {
  ExecutionBoundary,
  StepCapability,
  WorkflowStep,
  WorkflowStepMetadata,
} from '@nest-infra/workflow';

/**
 * Second step of search-logs: runs the resolved criteria against the log store and writes the page,
 * with the opaque cursor of the next one, to `state.page`.
 *
 * It is an outside call that can take seconds, so it holds no transaction (`External` +
 * `NoTransaction`). It reads only, so there is nothing to compensate.
 *
 * @example
 * await step.execute(input, state); // state.criteria set by ResolveLogSearchCriteriaStep
 * // state.page → { items: [...], hasMore: true, nextCursor: 'eyJ2IjoxLCJzIjpb…' }
 */
@Injectable()
export class SearchLogIndexStep implements WorkflowStep<
  string,
  SearchLogsInput,
  SearchLogsState
> {
  readonly metadata: WorkflowStepMetadata<string> = {
    version: 1,
    key: 'search-log-index',
    name: 'Search Log Index',
    description: 'Reads one page of api logs from the log store',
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
   * @throws LogSearchException `LOG_1015` when the criteria are missing from the state, and
   *   whatever `LogSearchException` the gateway throws for a store failure.
   */
  async execute(
    _request: Readonly<SearchLogsInput>,
    state: SearchLogsState,
  ): Promise<void> {
    if (!state.criteria) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1015 });
    }

    const result = await this.gateway.search(state.criteria);

    state.page = {
      items: result.items,
      hasMore: result.nextSort !== null,
      nextCursor:
        result.nextSort !== null
          ? encodeLogSearchCursor(result.nextSort)
          : null,
    };
  }
}
