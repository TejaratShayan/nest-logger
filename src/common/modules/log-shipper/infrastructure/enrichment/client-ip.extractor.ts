import { IncomingHttpHeaders } from 'node:http';

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

function firstHeaderValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) {
    return value.length > 0 ? value[0] : null;
  }
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function joinedHeaderValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) {
    const joined = value.filter((v) => typeof v === 'string' && v.trim().length > 0).join(', ');
    return joined.length > 0 ? joined : null;
  }
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function isPrivate(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (LOOPBACK.has(lower) || lower === '0.0.0.0' || lower === '::') {
    return true;
  }
  if (/^127\./.test(lower) || /^10\./.test(lower) || /^192\.168\./.test(lower) || /^169\.254\./.test(lower)) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(lower)) {
    return true;
  }
  // fc00::/7 unique-local IPv6 and fe80::/10 link-local IPv6
  return /^f[cd][0-9a-f]{2}:/.test(lower) || /^fe[89ab][0-9a-f]:/.test(lower);
}

/**
 * Normalizes a raw IP token: strips the `::ffff:` IPv4-mapped prefix, IPv6
 * brackets, and a trailing `:port` on IPv4. Returns null for anything unusable.
 */
export function normalizeIp(raw: string): string | null {
  let ip = raw.trim();
  if (ip.length === 0) {
    return null;
  }

  if (ip.startsWith('[')) {
    const closing = ip.indexOf(']');
    if (closing > 0) {
      ip = ip.slice(1, closing);
    }
  }

  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice('::ffff:'.length);
  }

  // IPv4 with port (a single colon; IPv6 has several)
  const colonCount = (ip.match(/:/g) ?? []).length;
  if (colonCount === 1) {
    ip = ip.slice(0, ip.indexOf(':'));
  }

  ip = ip.trim();
  return ip.length > 0 ? ip : null;
}

/**
 * `trust proxy` is not enabled on the gateway app, so `req.ip` is the proxy
 * address. The forwarded headers are parsed directly instead. Prefers the first
 * public hop in `x-forwarded-for`, falling back to the first hop overall.
 */
export function extractClientIp(
  headers: IncomingHttpHeaders,
  reqIp?: string,
  remoteAddress?: string,
): string | null {
  const forwardedFor = joinedHeaderValue(headers['x-forwarded-for']);
  if (forwardedFor) {
    const hops = forwardedFor
      .split(',')
      .map((hop) => normalizeIp(hop))
      .filter((hop): hop is string => hop !== null);

    const publicHop = hops.find((hop) => !isPrivate(hop));
    if (publicHop) {
      return publicHop;
    }
    if (hops.length > 0) {
      return hops[0];
    }
  }

  const candidates = [
    firstHeaderValue(headers['x-real-ip']),
    firstHeaderValue(headers['cf-connecting-ip']),
    reqIp,
    remoteAddress,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const normalized = normalizeIp(candidate);
      if (normalized) {
        return normalized;
      }
    }
  }

  return null;
}

export function extractForwardedFor(
  headers: IncomingHttpHeaders,
): string | null {
  return joinedHeaderValue(headers['x-forwarded-for']);
}

export function extractUserAgent(headers: IncomingHttpHeaders): string | null {
  return firstHeaderValue(headers['user-agent']);
}
