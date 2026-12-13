import { ApiLogRecord } from '../../domain/api-log-record';

export const LOG_SINK = 'LogSink';

export interface ILogSink {
  send(records: ApiLogRecord[]): Promise<void>;
}
