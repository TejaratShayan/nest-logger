import { Client } from '@elastic/elasticsearch';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { markErrorLogged } from '@nest-infra/exception';
import {
  ILogSearchGateway,
  LogSearchResult,
} from '../../application/ports/log-search.gateway';
import { LogEntryDetail } from '../../domain/log-entry';
import { LogSearchCriteria } from '../../domain/log-search-criteria';
import { LogSearchErrorCode } from '../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../exceptions/log-search.exception';
import {
  describeElasticsearchError,
  translateElasticsearchError,
} from './elasticsearch-error.translator';
import { ElasticsearchLogConnection } from './elasticsearch-log-connection';
import {
  LogSearchHits,
  mapLogDetail,
  mapLogSummary,
  readLogSearchHits,
} from './log-document.mapper';
import { LogFieldResolver } from './log-field.resolver';
import {
  buildLogByIdRequest,
  buildLogSearchRequest,
} from './log-search-query.builder';

/**
 * The log store behind `ILogSearchGateway`: Elasticsearch, over the daily indices Fluent Bit
 * writes the api logs to (`<GATEWAY_FLUENT_PREFIX>-*`).
 *
 * The query building, the mapping resolution and the document mapping live in their own files;
 * this class sends the requests and owns the failure policy:
 *
 * - not configured → `LOG_1004`;
 * - a client error → logged here once with its stack (class, message, status — never the
 *   request's headers) and replaced by its `LogSearchException` (see
 *   `translateElasticsearchError`);
 * - JSON that is not a search result → `LOG_1007`; a next page without sort values → `LOG_1018`;
 *   an answer cut short by Elasticsearch's own time limit → `LOG_1014` (the workflow executor
 *   logs these, with the devKey);
 * - anything else (a bug) → rethrown unchanged.
 *
 * @example
 * const result = await gateway.search(criteria);
 * // { items: [{ id: 'pX3-…', traceId: 'abc-1', … }], nextSort: null }
 */
@Injectable()
export class ElasticsearchLogSearchGateway implements ILogSearchGateway {
  private readonly logger = new Logger(ElasticsearchLogSearchGateway.name);
  private readonly maxBodyBytes: number;
  private readonly sensitiveKeys: string[];

  /**
   * @param connection - The client, index pattern and timeout.
   * @param fields - Resolves which concrete field each log field is queried on.
   * @param config - Supplies `GATEWAY_FLUENT_MAX_BODY_BYTES`, the body cap of the detail view.
   */
  constructor(
    private readonly connection: ElasticsearchLogConnection,
    private readonly fields: LogFieldResolver,
    config: ConfigService,
  ) {
    this.sensitiveKeys = config.get<string[]>('NEST_INFRA_LOG_SENSITIVE_KEYS', []);
    this.maxBodyBytes = config.get<number>(
      'GATEWAY_FLUENT_MAX_BODY_BYTES',
      32768,
    );
  }

  /**
   * Reads one page: at most `criteria.limit` records, and the sort values of the last one when
   * Elasticsearch returned more.
   *
   * @throws LogSearchException `LOG_1002`, `LOG_1004`–`LOG_1007`, `LOG_1014`, `LOG_1018`,
   *   `LOG_1019` as described on the class.
   */
  async search(criteria: LogSearchCriteria): Promise<LogSearchResult> {
    const { client, index } = this.requireConnection();
    try {
      const fields = await this.fields.resolve({
        index,
        readFieldCaps: (request) => client.fieldCaps(request),
      });
      const response: unknown = await client.search(
        buildLogSearchRequest({
          criteria,
          fields,
          index,
          timeoutMs: this.connection.timeoutMs,
        }),
      );
      const { hits } = this.requireHits(response);

      const page = hits.slice(0, criteria.limit);
      const hasMore = hits.length > criteria.limit;
      const last = page[page.length - 1];
      return {
        items: page.map(hit => mapLogSummary(hit, this.sensitiveKeys)),
        nextSort: hasMore && last ? this.requireSort(last.sort) : null,
      };
    } catch (error) {
      return this.fail({ operation: 'search', error });
    }
  }

  /**
   * Reads one record by its document id, over the log indices only.
   *
   * @returns The record, or null when no log document has the id.
   * @throws LogSearchException as for {@link search}.
   */
  async findById(id: string): Promise<LogEntryDetail | null> {
    const { client, index } = this.requireConnection();
    try {
      const response: unknown = await client.search(
        buildLogByIdRequest({
          id,
          index,
          timeoutMs: this.connection.timeoutMs,
        }),
      );
      const { hits } = this.requireHits(response);
      const hit = hits[0];
      return hit
        ? mapLogDetail({ hit, maxBodyBytes: this.maxBodyBytes, sensitiveKeys: this.sensitiveKeys })
        : null;
    } catch (error) {
      return this.fail({ operation: 'findById', error });
    }
  }

  private requireConnection(): { client: Client; index: string } {
    const { client, indexPattern } = this.connection;
    if (!client || !indexPattern) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1004 });
    }
    return { client, index: indexPattern };
  }

  private requireHits(response: unknown): LogSearchHits {
    const read = readLogSearchHits(response);
    if (!read) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1007 });
    }
    if (read.timedOut) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1014 });
    }
    return read;
  }

  private requireSort(
    sort: LogSearchResult['nextSort'],
  ): NonNullable<LogSearchResult['nextSort']> {
    if (!sort || sort.length === 0) {
      throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1018 });
    }
    return sort;
  }

  /**
   * The one place a failure leaves the gateway. A `LogSearchException` raised above goes on as it
   * is; a client error is logged with its stack, marked as logged and replaced by its refusal;
   * anything else is rethrown unchanged.
   */
  private fail(args: { operation: string; error: unknown }): never {
    const { operation, error } = args;
    if (error instanceof LogSearchException) {
      throw error;
    }
    const refusal = translateElasticsearchError(error);
    if (!refusal) {
      throw error;
    }
    this.logger.error(
      `Log search ${operation} failed: ${describeElasticsearchError(error)}`,
      error instanceof Error ? error.stack : undefined,
    );
    markErrorLogged(error);
    throw refusal;
  }
}
