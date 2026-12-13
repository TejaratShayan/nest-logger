import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { ApiLogRecord } from '../domain/api-log-record';
import { API_LOG_JOB, API_LOG_QUEUE } from '../infrastructure/queue/api-log.constants';
import { DirectLogDelivery } from '../../../../direct-log-delivery';
import { NestInfraTelemetry } from '../../../../nest-telemetry';

@Injectable()
export class LogShipper {
  private readonly logger = new Logger(LogShipper.name);
  constructor(
    @Optional() @InjectQueue(API_LOG_QUEUE) private readonly queue?: Queue,
    @Optional() private readonly direct?: DirectLogDelivery,
    @Optional() private readonly telemetry?: NestInfraTelemetry,
    @Optional() private readonly config?: ConfigService,
  ) {}

  ship(record: ApiLogRecord): void {
    try {
      this.telemetry?.observe(record);
      if (this.config?.get<boolean>('NEST_INFRA_LOG_SHIPPING_ENABLED') === false) return;
      if (this.direct) { this.direct.enqueue(record); return; }
      if (!this.queue) return;
      void this.queue.add(API_LOG_JOB, record, {
        attempts:3,backoff:{type:'exponential',delay:1000},
        removeOnComplete:true,removeOnFail:1000,
      }).catch(() => this.logger.warn('Failed to enqueue api log'));
    } catch { /* Logging must not fail the request. */ }
  }
}
