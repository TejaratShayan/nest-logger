import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiLogRecordFactory } from '../../log-shipper/application/api-log-record.factory';
import { LogShipper } from '../../log-shipper/application/log-shipper.service';
import { LogEnrichmentContext } from '../../log-shipper/infrastructure/enrichment/request.enricher';

import { RequestApiLogEvent } from '../infrastructure/queue/request-api-log.event';

@Injectable()
export class RequestLogger {
  constructor(
    private readonly shipper: LogShipper,
    private readonly factory: ApiLogRecordFactory,
    @Optional() private readonly config?: ConfigService,
  ) {}

  isEnabled(kind: 'REST'|'GRAPH'): boolean { return this.config?.get<boolean>(kind === 'GRAPH' ? 'NEST_INFRA_LOG_GRAPHQL' : 'NEST_INFRA_LOG_REST',true) ?? true; }
  get capturesRequestBody(): boolean { return this.config?.get<boolean>('NEST_INFRA_LOG_REQUEST_BODY',true) ?? true; }
  get capturesResponseBody(): boolean { return this.config?.get<boolean>('NEST_INFRA_LOG_RESPONSE_BODY',true) ?? true; }
  log(event: RequestApiLogEvent, context: LogEnrichmentContext | null): void {
    if (!this.isEnabled(event.requestType === 'GRAPH' ? 'GRAPH' : 'REST')) return;
    try { this.shipper.ship(
      this.factory.build(
        {
          requestId: event.requestId,
          kind: event.requestType === 'GRAPH' ? 'GRAPH' : 'REST',
          method: event.method,
          url: event.url,
          operation: event.operation ?? null,
          requestBody: event.requestBody,
          responseBody: event.responseBody,
          status: event.responseStatus ?? null,
          durationMs: event.durationMs,
          error: event.error ?? null,
          timestamp: event.timestamp,
          contentType: event.contentType ?? null,
        },
        context,
      ),
    ); } catch { /* Logging must never fail a request. */ }
  }
}
