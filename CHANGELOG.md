# Changelog

## 0.2.4

### Bug fixes and test hardening

- Fix false-positive `circular_reference` on shared non-circular DAG references, honor configured `maxBodyBytes > 32768` with accurate truncated byte counts, preserve `truncated`/`reason` on non-JSON body truncation, and treat sparse array holes as `null`.
- Fix `sanitizeUrl` password `@` leakage and `#fragment` secret redaction, and retain stack frames for scoped `@org/pkg` packages and `[as alias]` in `errorDetails`.
- Preserve `spanId`, `messageFingerprint`, and `outcome` in `GetLogEntryUseCase` and key `LogFieldResolver` cache/in-flight requests by index pattern.
- Fix GraphQL multi-operation selection by `operationName`, defend against `__proto__` pollution in query parsing, avoid logging empty `errors: []` as error level, and mark `IntrospectionQuery` as logged.
- Harden `x-forwarded-for` array and private IP range detection, tab/array `Authorization` header extraction, module config trimming and `transport.type` validation, empty `excludedPrefixes`, non-negative `durationMs`, and runtime log level fallback.
- Expanded automated test suite from 422 to 467 tests.

## 0.2.3

- Link the full GitHub Wiki, API reference, architecture and implementation scenarios from the npm README.
- Documentation-only release; runtime code unchanged. The Wiki reference signatures describe the preceding runtime-identical version.

## 0.2.2

### Documentation and packaging

- Complete npm README with installation, configuration, integration examples, API behavior, troubleshooting and known limitations.
- Added package discovery metadata, changelog and contribution guidance.
- Added links to the combined NestJS integration guide. No runtime source changes.

## 0.2.1

- Initial supported public npm release with MIT license.
- Generic example and test-fixture cleanup; GitHub CI and release preparation.
- Optional REST/GraphQL/outbound/application logging, direct or BullMQ delivery and telemetry bridge.

The 0.0.0-stage version is an npm staging placeholder, not a functional release.
