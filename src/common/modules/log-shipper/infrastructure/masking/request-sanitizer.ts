import { createHash } from 'node:crypto';

/** Bounded, detached diagnostic snapshots. Never invoke getters or serialize the live payload. */
export interface BodySnapshot {
  json: string;
  truncated: boolean;
  reason?: string;
  bytes?: number;
}

/**
 * Credential and secret keys redacted before exporting to OTel Collector,
 * matching and extending `censorshipObjectValue` used by `request_logger`.
 */
const SECRET_KEY =
  /password|passwd|secret|token|authorization|cookie|api[-_]?key|otp|captcha|pin|privatekey|certificate|clientsecret|client_secret|access_token|refresh_token/i;

/**
 * Large binary/base64 payload keys omitted so multi-MB PDFs or signature blobs
 * never flood OTel Collector.
 */
const BINARY_KEY =
  /base64|filecontent|signedpdf|pdfdata|imagedataurl|signfile|attachment/i;

const SECRET_TEXT =
  /(?:bearer\s+\S+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/gi;

const INLINE_CREDENTIAL_TEXT =
  /(?:password|passwd|secret|token|cookie|api[-_]?key|authorization)\s*[:=]\s*\S+/gi;

const SENSITIVE_QUERY_PARAM =
  /^(?:password|passwd|secret|token|authorization|cookie|api[-_]?key|apikey|otp|access_token|refresh_token|client_secret|cvv|cvv2|pin)$/i;

const MAX_BODY_BYTES = 32_768;
const TRAVERSAL_BUDGET = 28_000;
const MAX_NODES = 1024;
const MAX_OBJECT_KEYS = 100;
const MAX_ARRAY_ITEMS = 100;
const MAX_DEPTH = 10;
const MAX_STRING_LENGTH = 4096;

function redactSecretStrings(value: string): string {
  let out = value
    .replace(SECRET_TEXT, '*******')
    .replace(INLINE_CREDENTIAL_TEXT, '*******');
  if (out.includes('کد اعتبار سنجی')) {
    out = out.replace(/\b\d{4,6}\b/g, '*******');
  }
  return out;
}

/** Remove credentials from a bounded diagnostic message while keeping operational error text.
 * @example diagnosticText('provider timeout') // 'provider timeout'
 */
export function diagnosticText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return redactSecretStrings(value.slice(0, 1024));
}

/**
 * Keeps the real request URL path and query (matching `request_logger.url`)
 * while redacting any sensitive query parameters or embedded credentials.
 * @example sanitizeUrl('/account/inquiry/0377807510087?token=SECRET&foo=1')
 */
function sanitizeQuerySegment(
  rawSegment: string,
  sensitiveKeys: readonly string[],
): string {
  const params = new URLSearchParams(rawSegment);
  const sanitized = new URLSearchParams();
  for (const [key, val] of params.entries()) {
    sanitized.append(
      key,
      SENSITIVE_QUERY_PARAM.test(key) ||
        sensitiveKeys.some((k) => k.toLowerCase() === key.toLowerCase())
        ? '*******'
        : redactSecretStrings(val),
    );
  }
  return sanitized.toString();
}

export function sanitizeUrl(rawUrl: unknown, sensitiveKeys: readonly string[] = []): string {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') return '';
  const trimmed = rawUrl.trim().slice(0, 2048).replace(/(https?:\/\/)[^/\s]+@/i, '$1*******@');
  const hashIndex = trimmed.indexOf('#');
  const withoutHash = hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
  const rawHash = hashIndex === -1 ? '' : trimmed.slice(hashIndex + 1);
  let sanitizedHash = '';
  if (hashIndex !== -1) {
    if (rawHash.includes('=')) {
      try {
        sanitizedHash = `#${sanitizeQuerySegment(rawHash, sensitiveKeys)}`;
      } catch {
        sanitizedHash = '#*******';
      }
    } else {
      sanitizedHash = `#${redactSecretStrings(rawHash)}`;
    }
  }
  const queryIndex = withoutHash.indexOf('?');
  if (queryIndex === -1) {
    return `${redactSecretStrings(withoutHash)}${sanitizedHash}`;
  }
  const base = redactSecretStrings(withoutHash.slice(0, queryIndex));
  const rawQuery = withoutHash.slice(queryIndex + 1);
  try {
    const qs = sanitizeQuerySegment(rawQuery, sensitiveKeys);
    return `${qs ? `${base}?${qs}` : base}${sanitizedHash}`;
  } catch {
    return `${base}?*******${sanitizedHash}`;
  }
}

/**
 * Capture JSON/form bodies with `request_logger` parity for operations incident
 * investigation: preserves operational fields, keys, identifiers and Persian
 * messages while redacting credentials/secrets and bounding traversal/size.
 * Binary/streams are never consumed and getters are never invoked.
 * @example snapshotBody({ amount: 100, password: 'secret' }).json
 */
export function snapshotBody(
  input: unknown,
  sensitiveKeys: readonly string[] = [],
  maxBytes = MAX_BODY_BYTES,
): BodySnapshot {
  const effectiveMaxBytes =
    Number.isFinite(maxBytes) && maxBytes >= 1 ? Math.floor(maxBytes) : MAX_BODY_BYTES;
  const extraKeys = new Set(sensitiveKeys.map(key => key.toLowerCase()));
  let truncated = false;
  let reason: string | undefined;
  let budget = Math.max(TRAVERSAL_BUDGET, effectiveMaxBytes);
  let nodes = 0;
  const seen = new WeakSet<object>();
  const omitted = (why: string) => {
    truncated = true;
    reason ??= why;
    return '[OMITTED]';
  };
  const visit = (value: any, key: string, depth: number): any => {
    if (++nodes > MAX_NODES || budget <= 0) return omitted('size_limit');
    if ((SECRET_KEY.test(key) || extraKeys.has(key.toLowerCase())) && value !== undefined && value !== null) {
      return '*******';
    }
    if (BINARY_KEY.test(key) && value !== undefined && value !== null) {
      return omitted('binary');
    }
    if (value === null || value === undefined) return value ?? null;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : null;
    }
    if (typeof value === 'bigint') {
      return value.toString();
    }
    if (typeof value === 'string') {
      if (key === 'body') {
        if (Buffer.byteLength(value) > effectiveMaxBytes)
          return omitted('encoded_body_limit');
        try {
          return visit(JSON.parse(value), key, depth + 1);
        } catch {
          if (value.length > MAX_STRING_LENGTH) {
            truncated = true;
            reason ??= 'text_limit';
          }
          const clean = redactSecretStrings(value.slice(0, MAX_STRING_LENGTH));
          budget -= clean.length;
          return value.length > MAX_STRING_LENGTH
            ? `${clean}...[TRUNCATED]`
            : clean;
        }
      }
      if (value.length > MAX_STRING_LENGTH) {
        truncated = true;
        reason ??= 'text_limit';
        const clean = redactSecretStrings(value.slice(0, MAX_STRING_LENGTH));
        budget -= clean.length;
        return `${clean}...[TRUNCATED]`;
      }
      const clean = redactSecretStrings(value);
      budget -= clean.length;
      return clean;
    }
    if (typeof value !== 'object') return omitted('unsupported');
    if (depth >= MAX_DEPTH) return omitted('depth_limit');
    if (seen.has(value)) return omitted('circular_reference');
    if (
      Buffer.isBuffer(value) ||
      ArrayBuffer.isView(value) ||
      value instanceof ArrayBuffer
    )
      return omitted('binary');
    if (value instanceof Date)
      return Number.isFinite(value.getTime()) ? value.toISOString() : null;
    if (Array.isArray(value)) {
      if (value.length > MAX_ARRAY_ITEMS) omitted('array_limit');
      seen.add(value);
      try {
        return Array.from({length: Math.min(value.length, MAX_ARRAY_ITEMS)}, (_, index) => {
          const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
          if (!descriptor) return null;
          return 'value' in descriptor ? visit(descriptor.value, key, depth + 1) : omitted('accessor');
        });
      } finally {
        seen.delete(value);
      }
    }
    if (
      Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null
    )
      return omitted('non_json_object');
    seen.add(value);
    try {
      const result = Object.create(null);
      const isKeycloakPassword = Object.getOwnPropertyDescriptor(value, 'type')?.value === 'password';
      let count = 0;
      for (const property in value) {
        if (!Object.prototype.hasOwnProperty.call(value, property)) continue;
        if (++count > MAX_OBJECT_KEYS || budget <= 0) {
          omitted('object_limit');
          break;
        }
        budget -= property.length + 8;
        const descriptor = Object.getOwnPropertyDescriptor(value, property);
        if (!(descriptor && 'value' in descriptor)) {
          result[property] = omitted('accessor');
          continue;
        }
        if (isKeycloakPassword && property === 'value' && descriptor.value) {
          result[property] = '*******';
          continue;
        }
        result[property] = visit(descriptor.value, property, depth + 1);
      }
      return result;
    } finally {
      seen.delete(value);
    }
  };
  try {
    if (typeof input === 'string') {
      const rawText = input;
      const rawBytes = Buffer.byteLength(rawText, 'utf8');
      if (rawBytes > effectiveMaxBytes)
        return { json: 'null', truncated: true, reason: 'encoded_body_limit', bytes: rawBytes };
      try {
        input = JSON.parse(rawText);
      } catch {
        const clean = redactSecretStrings(rawText.slice(0, MAX_STRING_LENGTH));
        return {
          json: JSON.stringify(clean),
          truncated: rawText.length > MAX_STRING_LENGTH,
          ...(rawText.length > MAX_STRING_LENGTH
            ? { reason: 'text_limit' }
            : {}),
        };
      }
    }
    const json = JSON.stringify(visit(input, '', 0));
    const jsonBytes = Buffer.byteLength(json, 'utf8');
    if (jsonBytes > effectiveMaxBytes)
      return { json: 'null', truncated: true, reason: 'encoded_body_limit', bytes: jsonBytes };
    return { json, truncated, ...(reason ? { reason } : {}) };
  } catch {
    return { json: 'null', truncated: false, reason: 'snapshot_failed' };
  }
}

/** Error category, code, sanitized operational message, stack locations and fingerprint.
 * @example errorDetails(new Error('provider timeout'))
 */
export function errorDetails(error: any): Record<string, string> {
  try {
    const safeCode = (v: unknown) =>
      typeof v === 'string' && /^[A-Z][A-Z_]{0,79}$/.test(v) ? v : 'UNKNOWN';
    const type =
      typeof error?.name === 'string' && /^[A-Za-z]{1,80}$/.test(error.name)
        ? error.name
        : 'Error';
    const frames =
      typeof error?.stack === 'string'
        ? error.stack
            .split('\n')
            .slice(1, 9)
            .filter((line: string) =>
              /^\s+at [A-Za-z0-9_.$<>@ /\\():\[\]-]+$/.test(line),
            )
            .map((line: string) => diagnosticText(line))
            .join('\n')
        : '';
    const message =
      typeof error?.message === 'string' ? error.message.slice(0, 4096) : '';
    const category = /timeout|timed out/i.test(message)
      ? 'timeout'
      : /ECONNREFUSED|ENOTFOUND|ECONNRESET|network/i.test(message)
        ? 'connection_failure'
        : /forbidden|unauthoriz|access denied/i.test(message)
          ? 'access_denied'
          : /too many request/i.test(message)
            ? 'request_rejected'
            : /Cannot read properties of (null|undefined)/.test(message)
              ? 'null_reference'
              : 'application_error';
    return {
      'error.type': type,
      'error.code': safeCode(error?.extensions?.code ?? error?.code),
      'error.message': diagnosticText(message),
      'error.stack': frames,
      'error.category': category,
      'error.fingerprint': createHash('sha256')
        .update(`${type}:${category}:${frames.split('\n')[0] ?? ''}`)
        .digest('hex')
        .slice(0, 24),
    };
  } catch {
    return {
      'error.type': 'Error',
      'error.code': 'UNKNOWN',
      'error.message': '',
      'error.stack': '',
      'error.category': 'application_error',
      'error.fingerprint': 'unknown',
    };
  }
}
