export type CoreOperationType = 'query' | 'command';

export interface CoreApiLogEvent {
  requestId: string;
  method: string;
  url: string;
  coreModule: string;
  operationType: CoreOperationType;
  operation?: string;
  requestBody?: unknown;
  responseStatus?: number;
  responseBody?: unknown;
  durationMs: number;
  error?: string;
  timestamp: string;
}
