import { BullModule } from '@nestjs/bullmq';
import { DynamicModule, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DirectLogDelivery } from './direct-log-delivery';
import { NestInfraTelemetry, NestInfraTelemetryOptions } from './nest-telemetry';
import { NestInfraApplicationLogger, NestInfraApplicationLoggerOptions } from './nest-application-logger';
import type { ConnectionOptions } from 'bullmq';
import { WorkflowCompiler, WorkflowExecutor, NestWorkflowLogger, AlsWorkflowStepScope } from '@nest-infra/workflow';
import { ApiLogRecordFactory } from './common/modules/log-shipper/application/api-log-record.factory';
import { LogShipper } from './common/modules/log-shipper/application/log-shipper.service';
import { LOG_SINK } from './common/modules/log-shipper/application/ports/log-sink.port';
import { FluentBitLogSink } from './common/modules/log-shipper/infrastructure/http/fluent-bit-log-sink';
import { NoopLogSink } from './common/modules/log-shipper/infrastructure/http/noop-log-sink';
import { ApiLogConsumer } from './common/modules/log-shipper/infrastructure/queue/api-log.consumer';
import { API_LOG_QUEUE } from './common/modules/log-shipper/infrastructure/queue/api-log.constants';
import { RequestLogger } from './common/modules/request-logger/application/request-logger.service';
import { RequestContextMiddleware } from './common/middleware/request-context.middleware';
import { RequestLogInterceptor } from './common/modules/request-logger/infrastructure/adapters/rest/request-log.interceptor';
import { CoreLogger } from './infrastructure/core/logging/core-logger';
import { ElasticsearchLogConnection } from './common/modules/log-search/infrastructure/elasticsearch/elasticsearch-log-connection';
import { ElasticsearchLogSearchGateway } from './common/modules/log-search/infrastructure/elasticsearch/elasticsearch-log-search.gateway';
import { LogFieldResolver } from './common/modules/log-search/infrastructure/elasticsearch/log-field.resolver';
import { buildLogIndexPattern } from './common/modules/log-search/infrastructure/elasticsearch/log-index-pattern';
import { LOG_SEARCH_GATEWAY } from './common/modules/log-search/application/ports/log-search.gateway';
import { SearchLogsUseCase } from './common/modules/log-search/application/search-logs/search-logs.usecase';
import { SearchLogsWorkflow } from './common/modules/log-search/application/search-logs/search-logs.workflow';
import { ResolveLogSearchCriteriaStep } from './common/modules/log-search/application/search-logs/steps/resolve-log-search-criteria.step';
import { SearchLogIndexStep } from './common/modules/log-search/application/search-logs/steps/search-log-index.step';
import { GetLogEntryUseCase } from './common/modules/log-search/application/get-log-entry/get-log-entry.usecase';
import { GetLogEntryWorkflow } from './common/modules/log-search/application/get-log-entry/get-log-entry.workflow';
import { FetchLogEntryStep } from './common/modules/log-search/application/get-log-entry/steps/fetch-log-entry.step';

export interface NestInfraLoggerOptions {
  serviceName: string;
  environment: string;
  indexPrefix?: string;
  /** Existing setup retains legacy request capture; supplying requestLogger opts into explicit controls. */
  requestLogger?: { enabled?: boolean; rest?: boolean; graphql?: boolean; outbound?: boolean; requestBody?: boolean; responseBody?: boolean; includeContext?: boolean };
  applicationLogger?: NestInfraApplicationLoggerOptions;
  telemetry?: NestInfraTelemetryOptions;
  masking?: { sensitiveKeys?: string[]; maxBodyBytes?: number };
  transport?: { type: 'direct' | 'bullmq'; redis?: ConnectionOptions; prefix?: string; maxPending?: number };
  fluentBit?: { enabled?: boolean; url?: string; prefix?: string; timeoutMs?: number };
  elasticsearch?: { enabled?: boolean; url?: string; indexPrefix?: string; username?: string; password?: string; timeoutMs?: number; maxResults?: number; maxRangeDays?: number };
  redis?: { connection: ConnectionOptions; prefix?: string };
  maxBodyBytes?: number;
  sensitiveKeys?: string[];
  excludedPrefixes?: string[];
}

function positive(value: number | undefined, name: string) {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) throw new Error('Invalid logger option: ' + name);
}

function configuration(options: NestInfraLoggerOptions) {
  const serviceName = options.serviceName?.trim() ?? '';
  const environment = options.environment?.trim() ?? '';
  if (!serviceName || !environment) throw new Error('Logger serviceName and environment are required');
  const modern = options.requestLogger !== undefined || options.applicationLogger !== undefined || options.telemetry !== undefined || options.transport !== undefined || options.masking !== undefined || options.fluentBit?.enabled !== undefined || options.elasticsearch?.enabled !== undefined;
  const request = options.requestLogger;
  const capture = request?.enabled ?? !modern;
  const rest = capture && (request?.rest ?? !modern);
  const graphql = capture && (request?.graphql ?? !modern);
  const outbound = capture && (request?.outbound ?? !modern);
  const shipping = !!options.fluentBit && options.fluentBit.enabled !== false;
  const search = !!options.elasticsearch && options.elasticsearch.enabled !== false;
  const shipPrefix = options.fluentBit?.prefix ?? options.indexPrefix ?? '';
  const searchPrefix = options.elasticsearch?.indexPrefix ?? options.indexPrefix ?? shipPrefix;
  const transport = options.transport?.type ?? 'bullmq';
  if (transport !== 'bullmq' && transport !== 'direct') throw new Error('Invalid logger transport: ' + String(transport));
  const redis = options.transport?.redis ?? options.redis?.connection;
  const fluentUrl = options.fluentBit?.url?.trim() ?? '';
  const elasticUrl = options.elasticsearch?.url?.trim() ?? '';
  if (shipping && !buildLogIndexPattern(shipPrefix)) throw new Error('Logger indexPrefix must name a valid index');
  if (search && !buildLogIndexPattern(searchPrefix)) throw new Error('Logger indexPrefix must name a valid index');
  if (shipping && transport === 'bullmq' && !redis) throw new Error('Redis connection is required for Fluent Bit shipping');
  if (shipping && !fluentUrl) throw new Error('Fluent Bit URL is required');
  if (search && !elasticUrl) throw new Error('Elasticsearch URL is required');
  for (const [name,value] of Object.entries({maxBodyBytes: options.masking?.maxBodyBytes ?? options.maxBodyBytes, fluentTimeout: options.fluentBit?.timeoutMs, elasticTimeout: options.elasticsearch?.timeoutMs, maxResults: options.elasticsearch?.maxResults, maxRangeDays: options.elasticsearch?.maxRangeDays, maxPending: options.transport?.maxPending})) positive(value,name);
  const config = new ConfigService({
    NEST_INFRA_LOG_SERVICE_NAME: serviceName,
    ENV: environment,
    NEST_INFRA_LOG_REST: rest, NEST_INFRA_LOG_GRAPHQL: graphql, NEST_INFRA_LOG_OUTBOUND: outbound,
    NEST_INFRA_LOG_REQUEST_BODY: capture && (request?.requestBody ?? !modern),
    NEST_INFRA_LOG_RESPONSE_BODY: capture && (request?.responseBody ?? !modern),
    NEST_INFRA_LOG_INCLUDE_CONTEXT: capture && (request?.includeContext ?? !modern),
    NEST_INFRA_LOG_EXCLUDED_PREFIXES: options.excludedPrefixes ?? [],
    NEST_INFRA_LOG_SENSITIVE_KEYS: [...(options.sensitiveKeys ?? []), ...(options.masking?.sensitiveKeys ?? [])],
    GATEWAY_FLUENT_API: shipping ? fluentUrl : '',
    GATEWAY_FLUENT_PREFIX: shipPrefix,
    NEST_INFRA_LOG_SEARCH_PREFIX: searchPrefix,
    GATEWAY_FLUENT_TIMEOUT_MS: options.fluentBit?.timeoutMs ?? 2000,
    GATEWAY_FLUENT_MAX_BODY_BYTES: options.masking?.maxBodyBytes ?? options.maxBodyBytes ?? 32768,
    GATEWAY_ELASTICSEARCH_URL: search ? elasticUrl : '',
    GATEWAY_ELASTICSEARCH_USERNAME: search ? options.elasticsearch?.username ?? '' : '',
    GATEWAY_ELASTICSEARCH_PASSWORD: search ? options.elasticsearch?.password ?? '' : '',
    GATEWAY_ELASTICSEARCH_TIMEOUT_MS: options.elasticsearch?.timeoutMs ?? 5000,
    GATEWAY_ELASTICSEARCH_MAX_RESULTS: options.elasticsearch?.maxResults ?? 100,
    GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS: options.elasticsearch?.maxRangeDays ?? 31,
    NEST_INFRA_LOG_SEARCH_ENABLED: search,
    NEST_INFRA_LOG_SHIPPING_ENABLED: shipping,
  });
  return {config, serviceName, environment, rest, shipping, transport, redis};
}

/** Read-only workflows must keep functioning when the application database is down. */
function readOnlyExecutor() {
  const forbid = async (): Promise<never> => { throw new Error('Log search workflows cannot use transactions or outbox'); };
  return new WorkflowExecutor(
    { runWithoutTransaction: fn => fn(), runInTransaction: forbid },
    { enqueue: forbid, dispatchSync: forbid },
    new NestWorkflowLogger(),
    new AlsWorkflowStepScope(),
  );
}

@Module({})
export class NestInfraLoggerModule implements NestModule {
  static forRoot(options: NestInfraLoggerOptions): DynamicModule {
    const {config, serviceName, environment, rest, shipping, transport, redis} = configuration(options);
    const queue = shipping && transport === 'bullmq';
    const direct = shipping && transport === 'direct';
    const queuePrefix = options.transport?.prefix ?? options.redis?.prefix ?? (options.transport ? '{nest-log:' + serviceName + ':' + environment + '}' : 'nest-log:' + serviceName + ':' + environment);
    return {
      module: NestInfraLoggerModule,
      global: true,
      imports: queue ? [BullModule.registerQueue({ name: API_LOG_QUEUE, connection: redis!, prefix: queuePrefix })] : [],
      providers: [
        { provide: ConfigService, useValue: config },
        { provide: LOG_SINK, useFactory: () => shipping ? new FluentBitLogSink(config) : new NoopLogSink() },
        ...(queue ? [ApiLogConsumer] : []),
        ...(direct ? [{ provide: DirectLogDelivery, inject:[LOG_SINK], useFactory: (sink: import('./common/modules/log-shipper/application/ports/log-sink.port').ILogSink) => new DirectLogDelivery(sink, options.transport?.maxPending ?? 512) }] : []),
        { provide: NestInfraTelemetry, useFactory: () => new NestInfraTelemetry(options.telemetry) },
        { provide: NestInfraApplicationLogger, inject:[LogShipper, NestInfraTelemetry], useFactory: (shipper: LogShipper, telemetry: NestInfraTelemetry) => new NestInfraApplicationLogger(serviceName, environment, options.applicationLogger, shipper, telemetry) },
        ApiLogRecordFactory, LogShipper, RequestLogger, CoreLogger, RequestContextMiddleware,
        ...(rest ? [{ provide: APP_INTERCEPTOR, useClass: RequestLogInterceptor }] : []),
        ElasticsearchLogConnection, LogFieldResolver,
        { provide: LOG_SEARCH_GATEWAY, useClass: ElasticsearchLogSearchGateway },
        ResolveLogSearchCriteriaStep, SearchLogIndexStep, FetchLogEntryStep,
        SearchLogsWorkflow, GetLogEntryWorkflow,
        {
          provide: WorkflowCompiler,
          inject: [SearchLogsWorkflow, GetLogEntryWorkflow],
          useFactory: (search: SearchLogsWorkflow, get: GetLogEntryWorkflow) => {
            const compiler = new WorkflowCompiler();
            compiler.register(search);
            compiler.register(get);
            return compiler;
          },
        },
        { provide: WorkflowExecutor, useFactory: readOnlyExecutor },
        SearchLogsUseCase, GetLogEntryUseCase,
      ],
      exports: [NestInfraApplicationLogger, NestInfraTelemetry, ApiLogRecordFactory, LogShipper, RequestLogger, CoreLogger, ElasticsearchLogConnection, LOG_SEARCH_GATEWAY, SearchLogsUseCase, GetLogEntryUseCase],
    };
  }

  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestContextMiddleware).forRoutes('{*path}');
  }
}
