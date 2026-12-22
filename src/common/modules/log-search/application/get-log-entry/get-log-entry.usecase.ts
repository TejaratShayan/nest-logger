import { Injectable } from '@nestjs/common';
import {
  GetLogEntryInput,
  GetLogEntryResult,
  GetLogEntryState,
} from './get-log-entry.types';
import { LogSearchErrorCode } from '../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../exceptions/log-search.exception';
import { AbstractUseCase } from '@nest-infra/workflow';
import { WorkflowCompiler } from '@nest-infra/workflow';
import { WorkflowExecutor } from '@nest-infra/workflow';

/**
 * Opens one api log record for the panel's detail view: the full context of the request (client,
 * token claims, product, core call, masked bodies) behind a search result.
 *
 * @example
 * const entry = await useCase.execute({ id: 'pX3-PZIBm5d0kPqVQ1aZ' });
 * // { id: 'pX3-PZIBm5d0kPqVQ1aZ', traceId: '8f3a7c1e-…', statusCode: 500, requestBody: {…}, … }
 */
@Injectable()
export class GetLogEntryUseCase extends AbstractUseCase<
  GetLogEntryInput,
  GetLogEntryResult
> {
  private readonly workflowKey = 'get-log-entry';

  constructor(
    private readonly compiler: WorkflowCompiler,
    private readonly executor: WorkflowExecutor,
  ) {
    super();
  }

  /**
   * @throws LogSearchException `LOG_1017` when the workflow ends without a record, `LOG_1001`
   *   when no record has the id, and the gateway's store failures.
   */
  async execute(input: GetLogEntryInput): Promise<GetLogEntryResult> {
    const plan = this.compiler.compile<GetLogEntryInput, GetLogEntryState>(
      this.workflowKey,
    );
    const state = await this.executor.execute(plan, input);

    if (!state.entry) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1017 });
    }

    const entry = state.entry;
    return {
      id: entry.id,
      timestamp: entry.timestamp,
      indexedAt: entry.indexedAt,
      level: entry.level,
      service: entry.service,
      environment: entry.environment,
      kind: entry.kind,
      stream: entry.stream,
      traceId: entry.traceId,
      ...(entry.spanId !== undefined ? { spanId: entry.spanId } : {}),
      ...(entry.messageFingerprint !== undefined
        ? { messageFingerprint: entry.messageFingerprint }
        : {}),
      ...(entry.outcome !== undefined ? { outcome: entry.outcome } : {}),
      requestId: entry.requestId,
      correlationId: entry.correlationId,
      method: entry.method,
      path: entry.path,
      operation: entry.operation,
      statusCode: entry.statusCode,
      durationMs: entry.durationMs,
      message: entry.message,
      coreApp: entry.coreApp,
      username: entry.username,
      productSlug: entry.productSlug,
      chainSlug: entry.chainSlug,
      requestBody: entry.requestBody,
      responseBody: entry.responseBody,
      client: entry.client,
      auth: entry.auth,
      platform: entry.platform,
      core: entry.core,
    };
  }
}
