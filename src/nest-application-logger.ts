import { createHash, randomUUID } from 'node:crypto';
import type { ApiLogLevel, ApiLogRecord } from './common/modules/log-shipper/domain/api-log-record';
import { currentRequestContext } from './common/infrastructure/request-context';
import { LogShipper } from './common/modules/log-shipper/application/log-shipper.service';
import { NestInfraTelemetry } from './nest-telemetry';

export interface NestInfraApplicationLoggerOptions {
  enabled?: boolean;
  level?: ApiLogLevel;
}
const ranks = {debug:0,info:1,warn:2,error:3};

/** Explicit application/operational logging: fingerprint only, never raw text, SQL or stack. */
export class NestInfraApplicationLogger {
  constructor(
    private readonly service: string,
    private readonly environment: string,
    private readonly options: NestInfraApplicationLoggerOptions = {},
    private readonly shipper: LogShipper,
    private readonly telemetry: NestInfraTelemetry,
  ) {}

  log(message: unknown): void { this.emit('info', message); }
  warn(message: unknown): void { this.emit('warn', message); }
  error(message: unknown): void { this.emit('error', message); }
  debug(message: unknown): void { this.emit('debug', message); }
  operational(event: string, outcome: 'started'|'ok'|'error'|'unknown', durationMs = 0): void {
    if (!/^[a-z][a-z_.]{0,80}$/.test(event)) return;
    this.emit(outcome === 'error' ? 'error' : 'info', undefined, event, outcome, durationMs);
  }

  private emit(level: ApiLogLevel, message: unknown, event?: string, outcome?: string, durationMs = 0): void {
    const threshold = ranks[this.options?.level ?? 'info'] ?? ranks.info;
    if (!this.options?.enabled || ranks[level] < threshold) return;
    try {
      const requestId = randomUUID();
      const correlationId = currentRequestContext()?.correlationId ?? requestId;
      const span = this.telemetry.activeSpan();
      const record: ApiLogRecord = {
        timestamp:new Date().toISOString(),service:this.service,env:this.environment,level,
        kind:event ? 'OPERATIONAL':'APP',stream:'internal',requestId,correlationId,
        traceId:span?.traceId ?? correlationId, ...(span ? {spanId:span.spanId}:{}),
        ...(event ? {outcome} : {messageFingerprint:createHash('sha256').update((typeof message === 'string' ? message : typeof message).slice(0,8192)).digest('hex')}),
        http:{method:'',url:'',operation:event ?? 'application.log',status:null,durationMs:Number.isFinite(durationMs)&&durationMs>=0?durationMs:0,requestBody:null,responseBody:null,error:null},
        client:null,auth:null,platform:null,core:null,
      };
      this.shipper.ship(record);
    } catch { /* Diagnostic logging is best effort. */ }
  }
}
