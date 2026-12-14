# Nest Infra Logger

[![npm](https://img.shields.io/npm/v/@nest-infra/logger)](https://www.npmjs.com/package/@nest-infra/logger) [![CI](https://github.com/TejaratShayan/nest-logger/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/TejaratShayan/nest-logger/actions/workflows/ci.yml) [![License](https://img.shields.io/badge/license-MIT-blue)](https://github.com/TejaratShayan/nest-logger/blob/main/LICENSE)

Opt-in NestJS REST, GraphQL, outbound and application logging, credential masking, correlation, OpenTelemetry bridge, Fluent Bit shipping and Elasticsearch log search.

**Version documented:** 0.2.3. [Combined NestJS integration guide](https://github.com/TejaratShayan/nest-workflow/blob/main/docs/integration.md).


## Documentation

- [Complete Wiki](https://github.com/TejaratShayan/nest-logger/wiki)
- [Public API reference](https://github.com/TejaratShayan/nest-logger/wiki/API-Index)
- [Architecture and internals](https://github.com/TejaratShayan/nest-logger/wiki/Deep-Dive)
- [Implementation scenarios](https://github.com/TejaratShayan/nest-logger/wiki/Implementation-Scenarios)

## Contents

- [1. Install and choose features](#1-install-and-choose-features)
- [2. Minimal REST integration (no Redis)](#2-minimal-rest-integration-no-redis)
- [3. Configuration reference](#3-configuration-reference)
- [4. Delivery modes](#4-delivery-modes)
- [5. Apollo GraphQL integration](#5-apollo-graphql-integration)
- [6. Outbound calls](#6-outbound-calls)
- [7. Application events and OpenTelemetry](#7-application-events-and-opentelemetry)
- [8. Log search and detail](#8-log-search-and-detail)
- [9. Correlation, masking and privacy](#9-correlation-masking-and-privacy)
- [10. Troubleshooting and verification](#10-troubleshooting-and-verification)
- [Development](#development)

## 1. Install and choose features

```bash
npm install @nest-infra/logger@0.2.3 @nest-infra/exception@0.1.1 @nest-infra/workflow@0.1.1
```

Use Node.js >=24.21.0 <25, NestJS 12, Express 5, reflect-metadata and RxJS. The package includes Nest GraphQL/Apollo, BullMQ/ioredis, Elasticsearch client and OpenTelemetry API dependencies. No service is deployed automatically. Redis is required only for BullMQ shipping; Fluent Bit for HTTP log shipping; Elasticsearch for searching. A host OpenTelemetry SDK/provider is needed to export telemetry.

```text
HTTP request / Apollo operation / explicit CoreLogger / application event
  -> request context and record factory -> masking -> LogShipper
  -> direct bounded sender OR BullMQ/Redis -> Fluent Bit HTTP input
  -> configured Elasticsearch indexes (external deployment)
  -> authorized SearchLogsUseCase / GetLogEntryUseCase
  -> optional host OpenTelemetry metrics/log bridge
```

## 2. Minimal REST integration (no Redis)

```ts
import { Module } from '@nestjs/common';
import { NestInfraLoggerModule } from '@nest-infra/logger';

@Module({
  imports: [NestInfraLoggerModule.forRoot({
    serviceName: 'documents-api',
    environment: process.env.NODE_ENV ?? 'development',
    requestLogger: {
      enabled: true,
      rest: true,
      graphql: false,
      outbound: false,
      requestBody: false,
      responseBody: false,
      includeContext: false,
    },
    applicationLogger: { enabled: true, level: 'info' },
    masking: {
      maxBodyBytes: 32768,
      sensitiveKeys: ['nationalCode', 'accountNumber'],
    },
    transport: { type: 'direct', maxPending: 512 },
    fluentBit: {
      enabled: true,
      url: process.env.FLUENT_BIT_URL!,
      prefix: 'documents_logs',
      timeoutMs: 2000,
    },
    excludedPrefixes: ['/health', '/swagger'],
  })],
})
export class LoggingModule {}
```

Set FLUENT_BIT_URL to the HTTP input base URL in your environment. The sink posts a JSON array to URL/prefix and expects HTTP 2xx. Configure the receiving HTTP input and downstream routing to your Elasticsearch index prefix; the module does not configure Fluent Bit. Omit fluentBit (or set enabled: false) to disable shipping. Omit elasticsearch (or set enabled: false) to disable search. With shipping off and no telemetry provider, events have no external sink.

Register the module once. REST middleware supplies a correlation ID; the REST interceptor is registered only when enabled. The middleware also handles eligible failures before interceptors (e.g. guards). It sets x-request-id. Enable Nest shutdown hooks for graceful cleanup. Do not register another logger for the same event unless duplicate records are intentional.

## 3. Configuration reference

| Option | Meaning / default |
|---|---|
| serviceName, environment | Required nonempty service and deployment names. |
| requestLogger.enabled | Master request capture switch. |
| rest, graphql, outbound | Explicit opt-in capture by source in modern mode. |
| requestBody, responseBody, includeContext | Modern mode defaults false; opt in only after privacy review. |
| applicationLogger | enabled, level (debug/info/warn/error; default info). |
| masking | sensitiveKeys and maxBodyBytes (default 32768). |
| transport | type direct or bullmq, redis, prefix, maxPending (direct default 512). |
| fluentBit | enabled, url, prefix, timeoutMs (default 2000). |
| elasticsearch | enabled, url, indexPrefix, username, password, timeoutMs (5000), maxResults (100), maxRangeDays (31). |
| telemetry | enabled, tracing, metrics, logs, optional existing loggerProvider. |
| excludedPrefixes | Extra paths excluded from REST request logging. |
| indexPrefix, redis, maxBodyBytes, sensitiveKeys | Legacy flat options retained for compatibility. |

Supply nonempty valid prefixes when enabling a sink/search. Positive numeric limits must be safe positive integers. New option groups select modern explicit defaults; if using only old flat options, legacy request capture defaults apply. Prefer the explicit configuration above. Ship and search prefixes can differ, but the infrastructure must route to the indexes the search client actually reads.

## 4. Delivery modes

### Direct delivery

transport: { type: 'direct', maxPending: 512 } avoids Redis. A bounded in-memory queue batches records and sends one batch at a time. Overflow and permanently failed batches can be dropped, with bounded shutdown drain. Suitable for best-effort diagnostics; not durable audit or financial records.

### BullMQ delivery

Replace the transport option in the module configuration:

```ts
transport: {
  type: 'bullmq',
  redis: {
    host: process.env.REDIS_HOST!,
    port: Number(process.env.REDIS_PORT ?? 6379),
    password: process.env.REDIS_PASSWORD,
    maxRetriesPerRequest: null,
  },
  prefix: '{nest-log:documents-api:production}',
},
```

The package registers a BullMQ queue and consumer when shipping is enabled. Existing retry/backoff behavior applies. For Redis Cluster, provide a compatible connection configuration and hash-tagged queue prefix; test cluster routing and ownership in the real deployment. Queue failures are best effort and should not break requests. Protect the Redis endpoint, bound retention, monitor failed jobs and verify shutdown behavior. Do not use the log queue as a business outbox.

## 5. Apollo GraphQL integration

Enable requestLogger.graphql and register the exported plugin on the existing Apollo configuration:

```ts
// In the consumer's existing GraphQLModule.forRootAsync useFactory:
import { RequestLogger, createRequestLogPlugin } from '@nest-infra/logger';

// Include RequestLogger in the host factory's inject list.
export function graphqlLoggingOptions(requestLogger: RequestLogger) {
  return {
    plugins: [createRequestLogPlugin(requestLogger)],
    context: ({ req }: { req: unknown }) => ({ req }),
  };
}
```

Merge the returned plugin list into your existing ApolloDriver/Apollo Federation configuration, preserving context and other plugins. Import Logger in the root application (global provider) and inject RequestLogger. The plugin skips IntrospectionQuery and disabled capture. Add a custom GraphQL path to excludedPrefixes so REST logging does not duplicate it. GraphQL operation status and errors do not always correspond to HTTP status; errors are captured by the plugin. Body capture remains opt-in.

## 6. Outbound calls

Enable requestLogger.outbound. CoreLogger is explicit; it does not wrap Axios/fetch or automatically instrument arbitrary clients. Example using fetch:

```ts
import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CoreLogger } from '@nest-infra/logger';

@Injectable()
export class MetadataClient {
  constructor(private readonly logger: CoreLogger) {}

  async read(url: string) {
    // url is a trusted service endpoint configured by the host.
    const requestId = randomUUID();
    const started = Date.now();
    let status: number | undefined;
    let error: string | undefined;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      status = response.status;
      if (!response.ok) throw new Error('Metadata request failed');
      return await response.json();
    } catch (e) {
      error = e instanceof Error ? e.message : 'Metadata request failed';
      throw e;
    } finally {
      this.logger.log({
        requestId, method: 'GET', url,
        coreModule: 'metadata', operationType: 'query',
        operation: 'metadata.read', responseStatus: status,
        durationMs: Date.now() - started, error,
        timestamp: new Date().toISOString(),
      });
    }
  }
}
```

Pass requestBody/responseBody only when necessary and capture is enabled. Use a sanitized error message and configured endpoint, not arbitrary sensitive URL or user data. Inbound request context is used for correlation; background jobs need their own correlation strategy.

## 7. Application events and OpenTelemetry

```ts
import { Injectable } from '@nestjs/common';
import { NestInfraApplicationLogger } from '@nest-infra/logger';

@Injectable()
export class DocumentEvents {
  constructor(private readonly logger: NestInfraApplicationLogger) {}

  completed(durationMs: number) {
    this.logger.log('Document processing finished');
    this.logger.operational('document.completed', 'ok', durationMs);
  }
}
```

log, debug, warn and error emit message fingerprints rather than raw strings or SQL. operational(event, outcome, durationMs?) accepts started/ok/error/unknown; event names must be code-owned lower-case names using letters, underscore or dot. This does not replace Nest's ConsoleLogger or durable audit records.

Set telemetry: { enabled: true, tracing: true, metrics: true, logs: true } in forRoot. The bridge uses already configured host OpenTelemetry providers; it does not create/start/shut down an SDK or instrument network calls. It links an active valid span or request-context span, records log count/duration metrics and emits metadata-only log records. Pass telemetry.loggerProvider for a dedicated existing provider. Initialize instrumentation and propagation in the host before importing instrumented modules; avoid duplicate exporters.

## 8. Log search and detail

Enable Elasticsearch in the existing forRoot options:

```ts
elasticsearch: {
  enabled: true,
  url: process.env.ELASTICSEARCH_URL!,
  username: process.env.ELASTICSEARCH_USERNAME,
  password: process.env.ELASTICSEARCH_PASSWORD,
  indexPrefix: 'documents_logs',
  maxResults: 100,
  maxRangeDays: 31,
  timeoutMs: 5000,
},
```

Use a least-privilege read-only account. The application must enforce authorization before executing search or reading details. The module exports no public log route. The search workflows run independently of the app database with forbidden transaction/outbox adapters.

```ts
import { Injectable } from '@nestjs/common';
import {
  SearchLogsUseCase, GetLogEntryUseCase, LogLevelFilter,
} from '@nest-infra/logger';

@Injectable()
export class LogReader {
  constructor(
    private readonly searchLogs: SearchLogsUseCase,
    private readonly getLogEntry: GetLogEntryUseCase,
  ) {}

  async errors() {
    // Invoke only after authorization.
    const filters = { level: LogLevelFilter.ERROR, service: 'documents-api' };
    const first = await this.searchLogs.execute({ filters, limit: 20 });
    const next = first.pagination.nextCursor
      ? await this.searchLogs.execute({
          filters, limit: first.pagination.limit,
          from: first.pagination.from, to: first.pagination.to,
          cursor: first.pagination.nextCursor,
        })
      : null;
    return { first, next };
  }

  detail(id: string) {
    return this.getLogEntry.execute({ id });
  }
}
```

Search input includes filters, optional ISO-8601 from/to, limit and cursor. The response includes items and pagination {hasMore,nextCursor,limit,from,to}. Use the exact returned window and unchanged filters for subsequent pages; do not generate or modify cursor strings.

| Search behavior | Contract |
|---|---|
| Default to | Now. |
| Default from | to minus 24 hours (bounded by maxRangeDays); full allowed window for traceId/requestId/correlationId. |
| Bounds | from <= to; inclusive range, at most maxRangeDays. |
| Limit | Positive integer <= maxResults. |
| Sort | Newest indexed timestamp first, with requestId tie-breaker. |
| Exact filters | traceId, requestId, correlationId, service, environment, level, kind, stream, method, statusCode, operation, coreApp, username, productSlug, chainSlug. |
| Text | path phrase inside URL; message full text; search full text across error, URL and operation. Not a guaranteed substring search. |
| Error codes | LOG_1008 reversed dates; LOG_1009 range; LOG_1010 limit; LOG_1011 cursor; LOG_1012/1013 invalid dates. |

Kinds include REST, GRAPH, CORE, APP, OPERATIONAL. Streams inbound/outbound/internal; levels info/debug/warn/error. Search and detail return masked bodies. Keep the index mappings compatible with the record schema and check retention.

### GraphQL queries

The factory returns a class; register it as a provider in your consumer's GraphQL module. This is a wiring fragment: PrivilegedLogReaderGuard and ValidateGraphqlInput are application-owned, not package exports.

```ts
import {
  createLogSearchResolver, LogSearchValidationException,
} from '@nest-infra/logger';

const LogResolver = createLogSearchResolver({
  prefix: 'documents',
  guard: PrivilegedLogReaderGuard,
  validation: ValidateGraphqlInput(LogSearchValidationException),
  // authorizationMetadata: Roles({ roles: [...] }),
});
// Include LogResolver and any required guard providers in your module.
```

This creates documents_searchLogs and documents_logEntry, with package DTOs and GraphQL types. Test actual schema, guard enforcement and input validation. The validation decorator must reject invalid inputs; passing a no-op decorator is not adequate. GraphQL schema snapshots/clients using previous type names may require migration.

## 9. Correlation, masking and privacy

```ts
import { currentRequestContext } from '@nest-infra/logger';
import { configureExceptionTraceIdResolver } from '@nest-infra/exception';

configureExceptionTraceIdResolver(() => currentRequestContext()?.correlationId);
```

Configure once during startup. This links exception traceId to the request correlation ID; an active OpenTelemetry trace can have a separate trace ID. Keep both when investigating.

- Do not enable body or context capture by default in production. Masking limits size/depth and removes known credentials, binary data and sensitive fields. Custom PII, free text and path segments may still need redaction.
- Logged JWT claims are decoded, not verified; raw JWTs are not stored by the claim extractor. Never use logged claims, forwarded headers or correlation IDs as proof of identity.
- Configure trusted proxies, TLS, restricted HTTP ingress, retention, Elasticsearch read-only access and access audits. Do not expose log detail publicly.
- Test with real redacted inputs; never log database passwords, financial secrets or full personal identifiers.
- Diagnostic logging is best effort, not a financial/audit ledger; do not make business commits depend on it.

## 10. Troubleshooting and verification

| Symptom | Check |
|---|---|
| No REST logs | requestLogger.enabled/rest, excludedPrefixes and configured sink. |
| No GraphQL logs | Enabled flag and actual Apollo plugin registration. |
| No outbound logs | Invoke CoreLogger.log and enable outbound. |
| Module requires Redis | BullMQ transport with shipping enabled requires a Redis connection; use direct or disable shipping. |
| Fluent Bit receives nothing | Check URL/prefix, HTTP input, timeout, network, queue failure and sink response. |
| Elasticsearch search empty | Compare actual index mappings/prefix, time window and filters; inspect @timestamp. |
| Logs duplicated | Remove overlapping host exporters/interceptors/plugins. |
| 0.0.0-stage package | Install the explicit version 0.2.3. |

422 tests passed across 33 suites, including real Apollo execution, direct HTTP integration, telemetry-provider bridges, and HTTP -> BullMQ/Redis -> mock Fluent Bit integration. Real Fluent Bit, Elasticsearch, Redis Cluster and production host deployment still need separate acceptance tests.

## Development

```bash
npm ci --legacy-peer-deps --ignore-scripts
# POSIX shell; use equivalent directory creation on Windows
mkdir -p node_modules/@nest-infra/{exception,workflow}
npm pack @nest-infra/exception@0.1.1
npm pack @nest-infra/workflow@0.1.1
tar -xf nest-infra-exception-0.1.1.tgz -C node_modules/@nest-infra/exception --strip-components=1
tar -xf nest-infra-workflow-0.1.1.tgz -C node_modules/@nest-infra/workflow --strip-components=1
npm run build
npm test
node shipping.integration.cjs
npm pack
```

The lockfile is currently based on legacy-peer-deps. For development, after npm ci install the exact peer archives as shown below. This workaround is not required in the independently verified consumer installation. CI builds pinned dependency sources and the publish workflow uses published peer archives; normal peer resolution in a consumer should be validated separately. The Docker integration test creates a disposable loopback Redis container. See [module options](https://github.com/TejaratShayan/nest-logger/blob/main/src/nest-logger.module.ts), [source exports](https://github.com/TejaratShayan/nest-logger/blob/main/src/index.ts), [integration test](https://github.com/TejaratShayan/nest-logger/blob/main/shipping.integration.cjs) and [LICENSE](https://github.com/TejaratShayan/nest-logger/blob/main/LICENSE) (MIT).

## Project resources

- [Runnable integration smoke example](https://github.com/TejaratShayan/nest-workflow/blob/main/examples/consumer-smoke.cjs)

- [Changelog](https://github.com/TejaratShayan/nest-logger/blob/main/CHANGELOG.md)
- [Contributing](https://github.com/TejaratShayan/nest-logger/blob/main/CONTRIBUTING.md)
- [Report an issue](https://github.com/TejaratShayan/nest-logger/issues) (include versions and a minimal reproduction; never include private credentials or data).
- [MIT license](https://github.com/TejaratShayan/nest-logger/blob/main/LICENSE)

The published package has a compiled JavaScript entry point and TypeScript declarations. See the version-specific npm page for exact contents. Documentation releases do not change runtime behavior. The historical 0.0.0-stage placeholder is not a supported release.
