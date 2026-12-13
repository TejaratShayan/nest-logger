import { Injectable, Logger } from '@nestjs/common';
import { ILogSink } from '../../application/ports/log-sink.port';
import { ApiLogRecord } from '../../domain/api-log-record';

/**
 * Bound when GATEWAY_FLUENT_API is empty so local dev and CI boot without a
 * Fluent Bit instance. Warns once at construction so a misconfigured production
 * deploy is visible rather than silently dropping every log.
 */
@Injectable()
export class NoopLogSink implements ILogSink {
  private readonly logger = new Logger(NoopLogSink.name);

  constructor() {
    this.logger.warn(
      'GATEWAY_FLUENT_API is not set — api logs are discarded, nothing is shipped',
    );
  }

  async send(_records: ApiLogRecord[]): Promise<void> {
    return;
  }
}
