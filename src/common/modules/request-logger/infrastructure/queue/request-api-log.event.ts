import { RequestType } from '../../domain/request-api-log';

export interface RequestApiLogEvent {
  requestId: string;
  method: string;
  url: string;
  requestType: RequestType;
  operation?: string;
  requestBody?: unknown;
  responseStatus?: number;
  responseBody?: unknown;
  durationMs: number;
  error?: string;
  timestamp: string;
  /** Drives multipart body skipping in the masker. */
  contentType?: string | null;
}
