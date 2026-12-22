import { IncomingHttpHeaders } from 'node:http';

import {
  ApiLogAuth,
  ApiLogClient,
  ApiLogPlatform,
} from '../../domain/api-log-record';
import {
  extractClientIp,
  extractForwardedFor,
  extractUserAgent,
} from './client-ip.extractor';
import { extractAuth } from './jwt-claims.extractor';

/**
 * Structural view of the Express request. Declared locally rather than importing
 * `Platform` from `platform/product` so this module stays free of cross-module
 * dependencies (module isolation).
 */
interface IdentifiableLike {
  id?: unknown;
  slug?: unknown;
}

interface PlatformLike {
  product?: IdentifiableLike;
  chain?: IdentifiableLike;
}

export interface LoggableRequestLike {
  headers?: IncomingHttpHeaders;
  ip?: string;
  socket?: { remoteAddress?: string };
  platform?: PlatformLike;
  user?: { sub?: unknown; uid?: unknown };
}

export interface LogEnrichmentContext {
  correlationId: string;
  client: ApiLogClient;
  auth: ApiLogAuth | null;
  platform: ApiLogPlatform | null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function toPlatform(platform: PlatformLike | undefined): ApiLogPlatform | null {
  if (!platform) {
    return null;
  }
  const product = platform.product;
  const chain = platform.chain;
  if (!product && !chain) {
    return null;
  }
  return {
    productId: asString(product?.id),
    productSlug: asString(product?.slug),
    chainId: asString(chain?.id),
    chainSlug: asString(chain?.slug),
  };
}

/**
 * Must be called at emit time, not while middleware runs: `req.user` is set by
 * the authentication guard and `req.platform` by the platform guard, both of which run
 * after the request-context middleware.
 */
export function enrichFromRequest(
  req: LoggableRequestLike,
  correlationId: string,
): LogEnrichmentContext {
  const headers = req.headers ?? {};

  const client: ApiLogClient = {
    ip: extractClientIp(headers, req.ip, req.socket?.remoteAddress),
    forwardedFor: extractForwardedFor(headers),
    userAgent: extractUserAgent(headers),
  };

  const rawAuth = Array.isArray(headers.authorization)
    ? headers.authorization[0]
    : headers.authorization;
  const auth = extractAuth(
    typeof rawAuth === 'string' ? rawAuth : undefined,
  );

  // Fall back to the guard-populated user when there is no parseable token.
  const enrichedAuth: ApiLogAuth | null =
    auth && auth.subject === null && asString(req.user?.sub)
      ? { ...auth, subject: asString(req.user?.sub) }
      : auth;

  return {
    correlationId,
    client,
    auth: enrichedAuth,
    platform: toPlatform(req.platform),
  };
}
