export type ApiLogStream = 'inbound' | 'outbound' | 'internal';
export type ApiLogKind = 'REST' | 'GRAPH' | 'CORE' | 'APP' | 'OPERATIONAL';
export type ApiLogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface ApiLogClient {
  ip: string | null;
  forwardedFor: string | null;
  userAgent: string | null;
}

/**
 * Claims only — the raw bearer token is never carried here. `tokenFingerprint`
 * is a truncated SHA-256 of the token so two requests can be tied to the same
 * credential without the log holding a usable credential.
 */
export interface ApiLogAuth {
  present: boolean;
  scheme: string | null;
  subject: string | null;
  username: string | null;
  clientId: string | null;
  sessionState: string | null;
  issuer: string | null;
  roles: string[];
  issuedAt: string | null;
  expiresAt: string | null;
  tokenFingerprint: string | null;
}

export interface ApiLogPlatform {
  productId: string | null;
  productSlug: string | null;
  chainId: string | null;
  chainSlug: string | null;
}

export interface ApiLogHttp {
  method: string;
  url: string;
  operation: string | null;
  status: number | null;
  durationMs: number;
  requestBody: unknown;
  responseBody: unknown;
  error: string | null;
}

export interface ApiLogCore {
  app: string;
  operationType: string;
}

export interface ApiLogRecord {
  timestamp: string;
  service: string;
  env: string;
  level: ApiLogLevel;
  stream: ApiLogStream;
  kind: ApiLogKind;
  /** Inbound request id, shared by every core call that request triggers. */
  correlationId: string;
  /**
   * Same value as `correlationId`, surfaced under the name the API returns to
   * callers (`traceId` in the error body / `x-trace-id` header) so an error
   * report can be looked up in Fluent Bit by the exact id the user was given.
   */
  traceId: string;
  spanId?: string;
  messageFingerprint?: string;
  outcome?: string;
  /** This hop's own id. */
  requestId: string;
  http: ApiLogHttp;
  client: ApiLogClient | null;
  auth: ApiLogAuth | null;
  platform: ApiLogPlatform | null;
  core: ApiLogCore | null;
}
