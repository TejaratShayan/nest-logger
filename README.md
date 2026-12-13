# @nest-infra/logger

Shared private Nest Infra logging infrastructure for reusable applications. Node.js >=24.21 <25, NestJS 12. The package does not deploy Redis, Fluent Bit, Elasticsearch or a separate service.

## Setup

Register once in the application. All deployment values are supplied by the consumer, not hardcoded.

```ts
import { NestInfraLoggerModule } from '@nest-infra/logger';

NestInfraLoggerModule.forRoot({
  serviceName: 'example-app',
  environment: process.env.NODE_ENV ?? 'development',
  indexPrefix: 'nest_infra_example_app',
  redis: {
    connection: {
      host: process.env.REDIS_HOST!,
      port: Number(process.env.REDIS_PORT ?? 6379),
    },
  },
  fluentBit: {
    url: process.env.FLUENT_BIT_URL!,
    timeoutMs: 2000,
  },
  elasticsearch: {
    url: process.env.ELASTICSEARCH_URL!,
    username: process.env.ELASTICSEARCH_USERNAME,
    password: process.env.ELASTICSEARCH_PASSWORD,
    maxResults: 100,
    maxRangeDays: 31,
    timeoutMs: 5000,
  },
  maxBodyBytes: 32768,
  sensitiveKeys: ['nationalCode', 'accountSecret'],
  excludedPrefixes: ['/health', '/swagger'],
});
```

Omit fluentBit to explicitly disable shipping (no Redis connection required); omit elasticsearch to disable search. Shipping uses the existing BullMQ retry/backoff policy, queue namespace defaults to service/environment, and each record goes through the Fluent Bit HTTP sink. Elasticsearch reads only the configured index prefix. For Redis Cluster pass the consumer's compatible BullMQ Redis connection, with maxRetriesPerRequest set as required for workers; cluster behavior requires separate verification.

REST: request context middleware and interceptor are registered automatically. The middleware also captures failures before an interceptor (e.g. guards). Request ID is propagated via x-request-id. For Apollo GraphQL register the exported createRequestLogPlugin(requestLogger) in the consumer's Apollo plugin list. For custom GraphQL paths include those paths in excludedPrefixes. For outbound Core calls inject CoreLogger and call log(event); caller still owns HTTP transport.

## Log search

Inject SearchLogsUseCase or GetLogEntryUseCase to use search, date windows, cursor pagination, filters, and masked detail mapping. Workflows are read-only and use the shared @nest-infra/workflow engine with no database or outbox; transaction/outbox use is forbidden. Exceptions, validation decorators and error markers come from @nest-infra/exception. There is no public resolver by default.

To expose the two GraphQL queries, explicitly register a guarded resolver in the consuming module's providers:

```ts
const LogResolver = createLogSearchResolver({
  prefix: 'gateway',
  guard: PrivilegedLogReaderGuard,
  validation: ValidateGraphqlInput(LogSearchValidationException),
  // authorizationMetadata: Roles({ roles: [...] }),
});
```

The consumer supplies the authorization guard (must enforce authenticated support/admin access) and its validation decorator. DTOs and mapper are exported. Query names are configurable; GraphQL type names use NestInfraLog rather than gateway_Log, so existing clients with named fragments or schema snapshots require migration. The existing Gateway resolver can alternatively remain as a thin adapter using package use cases.

To use the same trace ID for application exceptions:

```ts
import { currentRequestContext } from '@nest-infra/logger';
import { configureExceptionTraceIdResolver } from '@nest-infra/exception';
configureExceptionTraceIdResolver(() => currentRequestContext()?.correlationId);
```

## Security and operations

Structured request and response bodies are masked and size-capped before sending, and again on detail reads. Raw JWTs are not stored; the JWT claims are decoded, not verified by the logger. Do not treat logged claims, forwarded IP headers, or correlation IDs as authentication evidence. Configure the trusted proxy and Elasticsearch least-privilege read access; protect the Fluent Bit endpoint and Redis. Logs can contain personal data, unstructured text, URL parameters and error messages; review application-specific redaction and retention before production use. Configure additional sensitiveKeys and excludedPrefixes. API log delivery is best effort, not a financial/audit ledger: queue errors must not fail the request and a permanent delivery failure can lose a record.

## Local development before registry publication

The two internal packages are peer dependencies. They are currently local tarballs in sibling folders; npm cannot resolve them from the public registry. The lockfile covers external dependencies and was generated with legacy-peer-deps. On the local workstation:

```sh
npm ci --legacy-peer-deps
# Install sibling packages built and packed locally (see peer-dependency notes).
mkdir -p node_modules/@nest-infra/{workflow,exception}
tar -xf ../nest-workflow/nest-infra-workflow-0.1.0.tgz -C node_modules/@nest-infra/workflow --strip-components=1
tar -xf ../nest-exception/nest-infra-exception-0.1.0.tgz -C node_modules/@nest-infra/exception --strip-components=1
npm run build
npm test
npm pack
```

Once both packages are published internally, configure @nest-infra registry access, regenerate the lockfile with the real registry, and use normal npm ci in CI. No registry tokens are stored in the repository.

Optional integration test (Docker with redis:7-alpine; a temporary loopback-only Redis container is created and stopped):

```sh
npm run build
node shipping.integration.cjs
```

The integration test exercises real HTTP, Nest middleware, BullMQ, Redis and an HTTP mock of Fluent Bit. Elasticsearch gateway tests use a real Elasticsearch client against a fake HTTP server. A full production Fluent Bit-to-Elasticsearch pipeline and Redis Cluster deployment still need testing. The package is private pending registry setup. Consumer integration must be tested separately.

## v0.2.0: optional features

The original v0.1.0 flat options still work and preserve the original capture defaults. Using the new option groups selects explicit opt-in behavior: REST, GraphQL, outbound, request/response bodies, enrichment, application logging and telemetry are disabled until enabled. Request context and credential masking are retained. The module does not start Redis workers or HTTP transports for disabled shipping, or an Elasticsearch client for disabled search.

```ts
NestInfraLoggerModule.forRoot({
  serviceName: 'example-app', // actual service name, e.g. payment or api
  environment: 'production',
  requestLogger: {
    enabled: true,
    rest: true,
    graphql: true,
    outbound: true,
    requestBody: false,
    responseBody: false,
    includeContext: false,
  },
  applicationLogger: { enabled: true, level: 'info' },
  masking: { maxBodyBytes: 32768, sensitiveKeys: ['nationalCode', 'accountNumber'] },
  telemetry: { enabled: true, tracing: true, metrics: true, logs: true },
  transport: { type: 'direct', maxPending: 512 },
  fluentBit: { enabled: true, url: process.env.FLUENT_API!, prefix: 'nest_infra_all' },
  elasticsearch: { enabled: true, url: process.env.ELASTICSEARCH_URL!, indexPrefix: 'nest_infra_all' },
});
```

- `transport: { type: 'direct' }` uses a bounded in-memory single-flight HTTP sender, without Redis. Failed batches and overflow are dropped (best-effort diagnostics); shutdown drains within a bounded time. `transport: { type: 'bullmq', redis: connection }` uses the existing BullMQ retries and workers. A Redis Cluster connection must use a compatible hash-tagged queue prefix.
- GraphQL remains an explicit host integration: add `createRequestLogPlugin(requestLogger)` to the host Apollo plugins; a disabled GraphQL flag makes it a no-op. Outbound calls still invoke `CoreLogger.log(event)`. REST automatically installs its interceptor only when enabled. The existing middleware still supplies request context. Register only once per Nest application.
- `NestInfraApplicationLogger` is injectable and explicit: `logger.log(message)`, `warn`, `error`, `debug`, and `logger.operational('payment.completed', 'ok', 12)`. Application records include a message fingerprint rather than raw text/SQL; operational event names are code-owned. No automatic replacement of the host ConsoleLogger or financial audit writes.
- OpenTelemetry uses the host's existing providers; no SDK initialization, duplicate instrumentation or SDK shutdown. Tracing correlates records to an existing active trace/span (the application must configure propagation/instrumentation). Metrics record emitted log counts/durations; log export sends metadata only. For a dedicated host log provider, pass `telemetry.loggerProvider`. Keep the old host exporter disabled for migrated events to avoid duplicates.
- Advanced bounded sanitization reuses the host application's snapshot policy (credential strings/keys, binary omission, size/depth limits, no accessor invocation on normal data). The search mapper also masks legacy body and URL/error fields. Arbitrary business identifiers in paths or free text may require extra application-level redaction. Restrict access and retention before production use.
- Application and operational records can be searched using APP/OPERATIONAL and internal filters; spanId, messageFingerprint and outcome are optional result fields. Existing API log records remain readable. Existing host operational/OTLP schemas are not automatically converted to the package schema.

### Compatibility and verification

Build and 422 tests passed across 33 suites, including actual Apollo operation execution, provider-bridge tests, an HTTP direct-delivery integration with a mock Fluent Bit endpoint, bounded queue failure tests, and the original real Redis/BullMQ HTTP shipping integration. Real Fluent Bit, Elasticsearch, Redis Cluster and the host application deployment are not yet verified. The Node >=24.21.0 <25 constraint remains (the host application's CI image must be aligned); this also applies to the shared internal dependencies. Registry publishing remains separate.


## Distribution status

This package is prepared for private source hosting. Registry publication and an open-source license require separate approval. The package scope is provisional.


## Continuous integration

GitHub Actions runs on pushes to main, pull requests targeting main, and manual dispatch. The workflow installs locked dependencies, type-checks, tests, builds and uploads the npm tarball as a seven-day artifact. It does not publish to any registry.

CI builds the two public dependencies at the exact versioned release commits and unpacks their npm tarballs into node_modules. No cross-repository secret is required, including for fork pull requests. The integration step uses a disposable Docker Redis container.


## License and releases

MIT (c) TejaratShayan. The npm package is configured for public publication. See [LICENSE](LICENSE).

Publishing uses the publish.yml GitHub Actions workflow and npm Trusted Publishing (OIDC). Set up the npm organization and authorize this exact repository and workflow before publishing. If the registry requires initial interactive publication, build and test the package and publish it from an authorized npm account first. No npm write token is stored in this repository. Releases must use a tag matching the package version; the workflow may also be run manually from main. Do not republish an existing npm version.

Publish @nest-infra/exception and @nest-infra/workflow version 0.1.1 before publishing logger. The publish workflow uses their actual registry tarballs, not local or GitHub source copies.
