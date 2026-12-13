import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { currentRequestContext } from '../../../common/infrastructure/request-context';
import { ApiLogRecordFactory } from '../../../common/modules/log-shipper/application/api-log-record.factory';
import { LogShipper } from '../../../common/modules/log-shipper/application/log-shipper.service';
import {
  enrichFromRequest,
  LogEnrichmentContext,
} from '../../../common/modules/log-shipper/infrastructure/enrichment/request.enricher';

import { CoreApiLogEvent } from './core-api-log.event';

@Injectable()
export class CoreLogger {
  constructor(
    private readonly shipper: LogShipper,
    private readonly factory: ApiLogRecordFactory,
    @Optional() private readonly config?: ConfigService,
  ) {}

  log(event: CoreApiLogEvent): void {
    if (this.config?.get<boolean>('NEST_INFRA_LOG_OUTBOUND',true) === false) return;
    try { this.shipper.ship(
      this.factory.build(
        {
          requestId: event.requestId,
          kind: 'CORE',
          method: event.method,
          url: event.url,
          operation: event.operation ?? null,
          requestBody: event.requestBody,
          responseBody: event.responseBody,
          status: event.responseStatus ?? null,
          durationMs: event.durationMs,
          error: event.error ?? null,
          timestamp: event.timestamp,
          core: {
            app: event.coreModule,
            operationType: event.operationType,
          },
        },
        this.inboundContext(),
      ),
    ); } catch { /* Logging must never fail a request. */ }
  }

  /**
   * Ties this core call back to the inbound request that caused it. Absent for
   * queue- or cron-initiated calls, in which case the record correlates to
   * itself.
   */
  private inboundContext(): LogEnrichmentContext | null {
    const store = currentRequestContext();
    if (!store) {
      return null;
    }
    return enrichFromRequest(store.req, store.correlationId);
  }
}
