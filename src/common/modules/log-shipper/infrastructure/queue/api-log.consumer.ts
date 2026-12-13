import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Logger } from '@nestjs/common';
import {
  ILogSink,
  LOG_SINK,
} from '../../application/ports/log-sink.port';
import { ApiLogRecord } from '../../domain/api-log-record';
import { API_LOG_QUEUE } from './api-log.constants';
import { Job } from 'bullmq';

@Processor(API_LOG_QUEUE)
export class ApiLogConsumer extends WorkerHost {
  private readonly logger = new Logger(ApiLogConsumer.name);

  constructor(
    @Inject(LOG_SINK)
    private readonly sink: ILogSink,
  ) {
    super();
  }

  async process(job: Job<ApiLogRecord>): Promise<void> {
    try {
      await this.sink.send([job.data]);
    } catch (error) {
      // warn, not error: a log-pipeline outage is not an application fault.
      // Rethrow so BullMQ applies the configured backoff.
      this.logger.warn(
        `Failed to ship api log ${job.data.requestId}: ${(error as Error)?.message}`,
      );
      throw error;
    }
  }
}
