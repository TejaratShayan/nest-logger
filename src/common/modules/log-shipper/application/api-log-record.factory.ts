import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiLogKind,
  ApiLogLevel,
  ApiLogRecord,
} from '../domain/api-log-record';
import { LogEnrichmentContext } from '../infrastructure/enrichment/request.enricher';
import { maskLogBody } from '../infrastructure/masking/log-body.masker';
import { diagnosticText, sanitizeUrl } from '../infrastructure/masking/request-sanitizer';
import { NestInfraTelemetry } from '../../../../nest-telemetry';


export interface ApiLogInput {
  requestId: string;
  kind: ApiLogKind;
  method: string;
  url: string;
  operation?: string | null;
  requestBody?: unknown;
  responseBody?: unknown;
  status?: number | null;
  durationMs: number;
  error?: string | null;
  timestamp: string;
  contentType?: string | null;
  core?: { app: string; operationType: string } | null;
}

@Injectable()
export class ApiLogRecordFactory {
  private readonly env: string;
  private readonly serviceName: string;
  private readonly sensitiveKeys: string[];
  private readonly maxBodyBytes: number;

  constructor(private readonly config: ConfigService, @Optional() private readonly telemetry?: NestInfraTelemetry) {
    this.serviceName = config.get<string>('NEST_INFRA_LOG_SERVICE_NAME', 'unknown');
    this.sensitiveKeys = config.get<string[]>('NEST_INFRA_LOG_SENSITIVE_KEYS', []);
    this.env =
      config.get<string>('ENV') ?? config.get<string>('NODE_ENV') ?? 'unknown';
    this.maxBodyBytes = config.get<number>(
      'GATEWAY_FLUENT_MAX_BODY_BYTES',
      32768,
    );
  }

  build(
    input: ApiLogInput,
    context: LogEnrichmentContext | null,
  ): ApiLogRecord {
    const maskOptions = {
      maxBytes: this.maxBodyBytes,
      sensitiveKeys: this.sensitiveKeys,
      contentType: input.contentType ?? null,
    };
    // No inbound context (cron / queue-initiated core calls): the hop is its
    // own correlation root.
    const correlationId = context?.correlationId ?? input.requestId;
    const span = this.telemetry?.activeSpan();
    const includeContext = this.config.get<boolean>('NEST_INFRA_LOG_INCLUDE_CONTEXT',true);

    return {
      timestamp: input.timestamp,
      service: this.serviceName,
      env: this.env,
      level: this.resolveLevel(input.status ?? null, input.error ?? null),
      stream: input.kind === 'CORE' ? 'outbound' : 'inbound',
      kind: input.kind,
      correlationId,
      traceId: span?.traceId ?? correlationId,
      ...(span ? {spanId:span.spanId} : {}),
      requestId: input.requestId,
      http: {
        method: input.method,
        url: sanitizeUrl(input.url, this.sensitiveKeys),
        operation: input.operation == null ? null : diagnosticText(input.operation),
        status: input.status ?? null,
        durationMs: input.durationMs,
        requestBody: this.config.get<boolean>('NEST_INFRA_LOG_REQUEST_BODY',true) ? maskLogBody(input.requestBody, maskOptions) : null,
        responseBody: this.config.get<boolean>('NEST_INFRA_LOG_RESPONSE_BODY',true) ? maskLogBody(input.responseBody, maskOptions) : null,
        error: input.error == null ? null : diagnosticText(input.error),
      },
      client: includeContext ? context?.client ?? null : null,
      auth: includeContext ? context?.auth ?? null : null,
      platform: includeContext ? context?.platform ?? null : null,
      core: input.core ?? null,
    };
  }

  private resolveLevel(
    status: number | null,
    error: string | null,
  ): ApiLogLevel {
    if ((error !== null && error.length > 0) || (status !== null && status >= 500)) {
      return 'error';
    }
    if (status !== null && status >= 400) {
      return 'warn';
    }
    return 'info';
  }
}
