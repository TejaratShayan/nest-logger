import { Logger, BeforeApplicationShutdown } from '@nestjs/common';
import type { ILogSink } from './common/modules/log-shipper/application/ports/log-sink.port';
import type { ApiLogRecord } from './common/modules/log-shipper/domain/api-log-record';

/** A bounded, single-flight sender. No Redis, polling timer or unbounded promises. */
export class DirectLogDelivery implements BeforeApplicationShutdown {
  private readonly pending: ApiLogRecord[] = [];
  private readonly logger = new Logger(DirectLogDelivery.name);
  private running?: Promise<void>;
  private closing = false;
  private dropped = 0;
  private lastWarning = 0;

  constructor(private readonly sink: ILogSink, private readonly maxPending = 512) {}

  enqueue(record: ApiLogRecord): void {
    if (this.closing || this.pending.length >= this.maxPending) {
      this.drop();
      return;
    }
    this.pending.push(record);
    this.start();
  }

  private drop(): void {
    this.dropped++;
    if (Date.now() - this.lastWarning > 30000) {
      this.lastWarning = Date.now();
      this.logger.warn('Direct log delivery dropped records: ' + this.dropped);
    }
  }

  private start(): void {
    if (this.running || !this.pending.length) return;
    this.running = Promise.resolve().then(async () => {
      while (this.pending.length) {
        const batch = this.pending.splice(0, 64);
        try { await this.sink.send(batch); }
        catch { for (const _record of batch) this.drop(); }
      }
    }).finally(() => { this.running = undefined; this.start(); });
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.closing = true;
    if (!this.running) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([this.running, new Promise<void>(resolve => { timer = setTimeout(resolve, 3500); })]);
    } finally {
      clearTimeout(timer);
      this.pending.length = 0;
    }
  }
}
