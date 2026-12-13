import { Injectable } from '@nestjs/common';
import {
  SearchLogsInput,
  SearchLogsResult,
  SearchLogsState,
} from './search-logs.types';
import { LogSearchErrorCode } from '../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../exceptions/log-search.exception';
import { AbstractUseCase } from '@nest-infra/workflow';
import { WorkflowCompiler } from '@nest-infra/workflow';
import { WorkflowExecutor } from '@nest-infra/workflow';

/**
 * Searches the api logs shipped through Fluent Bit: any combination of filters (AND), a bounded
 * time window, newest first, one page at a time.
 *
 * @example
 * const result = await useCase.execute({ filters: { traceId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33' } });
 * // { items: [...], pagination: { hasMore: false, nextCursor: null, limit: 100, from: '…', to: '…' } }
 */
@Injectable()
export class SearchLogsUseCase extends AbstractUseCase<
  SearchLogsInput,
  SearchLogsResult
> {
  private readonly workflowKey = 'search-logs';

  constructor(
    private readonly compiler: WorkflowCompiler,
    private readonly executor: WorkflowExecutor,
  ) {
    super();
  }

  /**
   * @throws LogSearchException `LOG_1016` when the workflow ends without criteria or a page, and
   *   every refusal its steps throw (window, page size, cursor, store failures).
   */
  async execute(input: SearchLogsInput): Promise<SearchLogsResult> {
    const plan = this.compiler.compile<SearchLogsInput, SearchLogsState>(
      this.workflowKey,
    );
    const state = await this.executor.execute(plan, input);

    if (!state.criteria || !state.page) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1016 });
    }

    return {
      items: state.page.items,
      pagination: {
        hasMore: state.page.hasMore,
        nextCursor: state.page.nextCursor,
        limit: state.criteria.limit,
        from: state.criteria.from.toISOString(),
        to: state.criteria.to.toISOString(),
      },
    };
  }
}
