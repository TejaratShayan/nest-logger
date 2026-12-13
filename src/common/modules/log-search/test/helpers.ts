import { ConfigService } from '@nestjs/config';
import { makeExecutor } from './workflow-test.helper';
import { GetLogEntryUseCase } from '../application/get-log-entry/get-log-entry.usecase';
import { GetLogEntryWorkflow } from '../application/get-log-entry/get-log-entry.workflow';
import { FetchLogEntryStep } from '../application/get-log-entry/steps/fetch-log-entry.step';
import {
  ILogSearchGateway,
  LogSearchResult,
} from '../application/ports/log-search.gateway';
import { SearchLogsUseCase } from '../application/search-logs/search-logs.usecase';
import { SearchLogsWorkflow } from '../application/search-logs/search-logs.workflow';
import { ResolveLogSearchCriteriaStep } from '../application/search-logs/steps/resolve-log-search-criteria.step';
import { SearchLogIndexStep } from '../application/search-logs/steps/search-log-index.step';
import {
  LogEntryDetail,
  LogEntrySummary,
} from '../domain/log-entry';
import { LogSearchCriteria } from '../domain/log-search-criteria';
import { WorkflowCompiler } from '@nest-infra/workflow';

/** The instant every time-dependent spec freezes the clock at. */
export const NOW = new Date('2026-10-07T12:00:00.000Z');

/**
 * A real `ConfigService` over the given values, with the log-search defaults underneath.
 *
 * @example
 * makeConfig({ GATEWAY_ELASTICSEARCH_MAX_RESULTS: 10 }).get('GATEWAY_ELASTICSEARCH_MAX_RESULTS'); // 10
 */
export function makeConfig(
  values: Record<string, string | number> = {},
): ConfigService {
  return new ConfigService({
    GATEWAY_ELASTICSEARCH_MAX_RESULTS: 100,
    GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS: 31,
    GATEWAY_ELASTICSEARCH_TIMEOUT_MS: 5000,
    GATEWAY_FLUENT_PREFIX: 'nest_infra_gateway',
    GATEWAY_FLUENT_MAX_BODY_BYTES: 32768,
    ...values,
  });
}

/**
 * A search result as the gateway returns it: an inbound REST error of trace `trace-1`.
 *
 * @example
 * makeSummary({ id: 'b', statusCode: 404 });
 */
export function makeSummary(
  overrides: Partial<LogEntrySummary> = {},
): LogEntrySummary {
  return {
    id: 'doc-1',
    timestamp: '2026-10-07T10:32:11.123Z',
    indexedAt: '2026-10-07T10:32:11.410Z',
    level: 'error',
    service: 'gateway',
    environment: 'production',
    kind: 'REST',
    stream: 'inbound',
    traceId: 'trace-1',
    requestId: 'trace-1',
    correlationId: 'trace-1',
    method: 'POST',
    path: '/v1/example-product/main/payment',
    operation: '/v1/:productSlug/:chainSlug/payment',
    statusCode: 500,
    durationMs: 182,
    message: 'RabbitMQ connection failed',
    coreApp: null,
    username: 'operator-1',
    productSlug: 'example-product',
    chainSlug: 'main',
    ...overrides,
  };
}

/**
 * A record's detail as the gateway returns it.
 *
 * @example
 * makeDetail({ id: 'doc-2', requestBody: { amount: 1 } });
 */
export function makeDetail(
  overrides: Partial<LogEntryDetail> = {},
): LogEntryDetail {
  return {
    ...makeSummary(),
    requestBody: { amount: 1000, password: '*******' },
    responseBody: null,
    client: { ip: '5.160.1.20', forwardedFor: null, userAgent: 'Mozilla/5.0' },
    auth: {
      present: true,
      scheme: 'Bearer',
      subject: 'sub-1',
      username: 'operator-1',
      clientId: 'gateway-panel',
      issuer: 'https://sso.example/realms/nest-infra',
      roles: ['support-user'],
      issuedAt: '2026-10-07T10:00:00.000Z',
      expiresAt: '2026-10-07T10:30:00.000Z',
      tokenFingerprint: '3fa9c2d1e0b4a7f6',
    },
    platform: {
      productId: '42',
      productSlug: 'example-product',
      chainId: '7',
      chainSlug: 'main',
    },
    core: null,
    ...overrides,
  };
}

/**
 * In-memory log store. `search` answers `searchResult` and
 * records the criteria it got; `findById` looks the id up in `entries`. Each operation has its own
 * failure knob.
 *
 * @example
 * const gateway = new FakeLogSearchGateway();
 * gateway.searchResult = { items: [makeSummary()], nextSort: null };
 * gateway.entries.set('doc-1', makeDetail());
 */
export class FakeLogSearchGateway implements ILogSearchGateway {
  searchResult: LogSearchResult = { items: [], nextSort: null };
  readonly entries = new Map<string, LogEntryDetail>();
  readonly searches: LogSearchCriteria[] = [];
  readonly lookups: string[] = [];
  failSearch: Error | null = null;
  failFind: Error | null = null;

  async search(criteria: LogSearchCriteria): Promise<LogSearchResult> {
    await Promise.resolve();
    if (this.failSearch) throw this.failSearch;
    this.searches.push(criteria);
    return this.searchResult;
  }

  async findById(id: string): Promise<LogEntryDetail | null> {
    await Promise.resolve();
    if (this.failFind) throw this.failFind;
    this.lookups.push(id);
    return this.entries.get(id) ?? null;
  }
}

/** Both use cases over one fake log store. */
export interface LogSearchTestContext {
  gateway: FakeLogSearchGateway;
  searchLogs: SearchLogsUseCase;
  getLogEntry: GetLogEntryUseCase;
}

/**
 * Real compiler, executor, workflows and steps; only the log store is faked.
 *
 * @param config - Optional configuration (page size, window) for the criteria step.
 *
 * @example
 * const ctx = makeContext();
 * ctx.gateway.searchResult = { items: [makeSummary()], nextSort: null };
 * await ctx.searchLogs.execute({ filters: { traceId: 'trace-1' } });
 */
export function makeContext(
  config: ConfigService = makeConfig(),
): LogSearchTestContext {
  const gateway = new FakeLogSearchGateway();
  const compiler = new WorkflowCompiler();
  compiler.register(
    new SearchLogsWorkflow(
      new ResolveLogSearchCriteriaStep(config),
      new SearchLogIndexStep(gateway),
    ),
  );
  compiler.register(new GetLogEntryWorkflow(new FetchLogEntryStep(gateway)));
  const executor = makeExecutor();
  return {
    gateway,
    searchLogs: new SearchLogsUseCase(compiler, executor),
    getLogEntry: new GetLogEntryUseCase(compiler, executor),
  };
}

/**
 * The devKey a rejected promise carries, read from the Gateway error envelope (also through a
 * `StepExecutionException`, which keeps the step's devKey).
 *
 * @example
 * await expect(devKeyOf(promise)).resolves.toBe('LOG_1008');
 */
export async function devKeyOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (
      error instanceof Error &&
      'getResponse' in error &&
      typeof error.getResponse === 'function'
    ) {
      const response: unknown = error.getResponse();
      if (
        typeof response === 'object' &&
        response !== null &&
        'devKey' in response &&
        typeof response.devKey === 'string'
      ) {
        return response.devKey;
      }
    }
    throw error;
  }
  throw new Error('expected the promise to reject');
}
