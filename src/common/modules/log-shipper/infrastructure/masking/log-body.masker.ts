import { snapshotBody } from './request-sanitizer';

export interface MaskLogBodyOptions {
  maxBytes: number;
  sensitiveKeys?: readonly string[];
  contentType?: string | null;
}

/** Bounded, detached, always-redacted body capture. Never serializes the live object. */
export function maskLogBody(body: unknown, options: MaskLogBodyOptions): unknown {
  if (body === undefined || body === null) return null;
  if (options.contentType?.toLowerCase().includes('multipart/form-data')) return { skipped: 'multipart' };
  try {
    const snapshot = snapshotBody(
      body,
      [...(options.sensitiveKeys ?? []), 'cvv', 'cvv2'],
      Math.max(32_768, options.maxBytes),
    );
    if (['snapshot_failed','unsupported','circular_reference'].includes(snapshot.reason ?? '')) return { unserializable: true };
    const bytes = snapshot.bytes ?? Buffer.byteLength(snapshot.json, 'utf8');
    if (snapshot.truncated || bytes > options.maxBytes) return { truncated: true, bytes };
    return JSON.parse(snapshot.json);
  } catch {
    return { unserializable: true };
  }
}
