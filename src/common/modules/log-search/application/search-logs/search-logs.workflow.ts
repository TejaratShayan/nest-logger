import { Injectable } from '@nestjs/common';
import {
  SearchLogsInput,
  SearchLogsState,
} from './search-logs.types';
import { ResolveLogSearchCriteriaStep } from './steps/resolve-log-search-criteria.step';
import { SearchLogIndexStep } from './steps/search-log-index.step';
import { WorkflowDefinition } from '@nest-infra/workflow';

/**
 * search-logs: resolve the criteria (window, page size, cursor), then read one page from the log
 * store. Neither step touches the database.
 *
 * @example
 * compiler.register(new SearchLogsWorkflow(resolveStep, searchStep));
 * const plan = compiler.compile<SearchLogsInput, SearchLogsState>('search-logs');
 */
@Injectable()
export class SearchLogsWorkflow implements WorkflowDefinition<
  SearchLogsInput,
  SearchLogsState
> {
  readonly key = 'search-logs';
  readonly steps;

  constructor(
    resolveCriteria: ResolveLogSearchCriteriaStep,
    searchIndex: SearchLogIndexStep,
  ) {
    this.steps = [resolveCriteria, searchIndex];
  }

  /** @returns A fresh, empty state for one execution. */
  createInitialState(): SearchLogsState {
    return {};
  }
}
