import { context, metrics, trace, type SpanContext } from '@opentelemetry/api';
import { logs, SeverityNumber, type LoggerProvider } from '@opentelemetry/api-logs';
import { currentRequestContext } from './common/infrastructure/request-context';
import type { ApiLogRecord } from './common/modules/log-shipper/domain/api-log-record';

export interface NestInfraTelemetryOptions {
  enabled?: boolean;
  tracing?: boolean;
  metrics?: boolean;
  logs?: boolean;
  /** Optional dedicated existing host provider. Never creates or shuts down an SDK. */
  loggerProvider?: LoggerProvider;
}

const severity = { debug: SeverityNumber.DEBUG, info: SeverityNumber.INFO, warn: SeverityNumber.WARN, error: SeverityNumber.ERROR };

/** Bridges to providers already configured by the host. Disabled features are no-ops. */
export class NestInfraTelemetry {
  constructor(private readonly options: NestInfraTelemetryOptions = {}) {}

  activeSpan(): SpanContext | undefined {
    if (!this.options.enabled || !this.options.tracing) return;
    try {
      const span = trace.getSpan(context.active())?.spanContext();
      return span && trace.isSpanContextValid(span) ? span : currentRequestContext()?.span;
    } catch { return; }
  }

  observe(record: ApiLogRecord): void {
    if (!this.options.enabled) return;
    try {
      if (this.options.metrics) {
        const meter = metrics.getMeter('nest-infra.logger');
        const attrs = { 'service.name': record.service, 'log.kind': record.kind, 'log.level': record.level };
        meter.createCounter('nest-infra.logger.records').add(1, attrs);
        if (record.kind !== 'APP' && Number.isFinite(record.http.durationMs)) {
          meter.createHistogram('nest-infra.logger.duration', {unit:'ms'}).record(record.http.durationMs, attrs);
        }
      }
    } catch { /* Observability cannot change a business outcome. */ }
    try {
      if (this.options.logs) {
        const logger = (this.options.loggerProvider ?? logs.getLoggerProvider()).getLogger('nest-infra.logger');
        logger.emit({
          severityNumber: severity[record.level],
          severityText: record.level.toUpperCase(),
          body: 'nest-infra.' + record.kind.toLowerCase(),
          attributes: {
            'service.name': record.service, 'deployment.environment': record.env,
            'nest-infra.request.id': record.requestId, 'nest-infra.correlation.id': record.correlationId,
            'nest-infra.trace.id': record.traceId,
            ...(record.spanId ? {'nest-infra.span.id':record.spanId} : {}),
            ...(record.http.status == null ? {} : {'http.response.status_code':record.http.status}),
            'nest-infra.duration_ms': record.http.durationMs,
            ...(record.messageFingerprint ? {'nest-infra.message.fingerprint':record.messageFingerprint} : {}),
            ...(record.outcome ? {'nest-infra.outcome':record.outcome} : {}),
          },
        });
      }
    } catch { /* Fail open; do not recursively log exporter errors. */ }
  }
}
