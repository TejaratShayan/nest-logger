import { createHash } from 'node:crypto';

import { ApiLogAuth } from '../../domain/api-log-record';

interface JwtClaims {
  sub?: unknown;
  preferred_username?: unknown;
  azp?: unknown;
  client_id?: unknown;
  session_state?: unknown;
  iss?: unknown;
  iat?: unknown;
  exp?: unknown;
  realm_access?: unknown;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asIsoDate(value: unknown): string | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const date = new Date(value * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function asRoles(realmAccess: unknown): string[] {
  if (!realmAccess || typeof realmAccess !== 'object') {
    return [];
  }
  const roles = (realmAccess as { roles?: unknown }).roles;
  if (!Array.isArray(roles)) {
    return [];
  }
  return roles.filter((role): role is string => typeof role === 'string');
}

function decodeClaims(token: string): JwtClaims | null {
  const segments = token.split('.');
  if (segments.length !== 3) {
    return null;
  }
  try {
    const payload = Buffer.from(segments[1], 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(payload);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as JwtClaims;
  } catch {
    return null;
  }
}

/** Truncated SHA-256 — enough to correlate sessions, useless as a credential. */
export function fingerprintToken(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 16);
}

/**
 * Builds the auth block from an Authorization header. The raw token is NEVER
 * returned. An unparseable token still yields `present: true` with null claims
 * rather than throwing.
 */
export function extractAuth(
  authorizationHeader: string | undefined,
): ApiLogAuth | null {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }

  const trimmed = authorizationHeader.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const separator = trimmed.indexOf(' ');
  const scheme = separator > 0 ? trimmed.slice(0, separator) : null;
  const token = separator > 0 ? trimmed.slice(separator + 1).trim() : trimmed;

  const empty: ApiLogAuth = {
    present: true,
    scheme,
    subject: null,
    username: null,
    clientId: null,
    sessionState: null,
    issuer: null,
    roles: [],
    issuedAt: null,
    expiresAt: null,
    tokenFingerprint: token.length > 0 ? fingerprintToken(token) : null,
  };

  const claims = decodeClaims(token);
  if (!claims) {
    return empty;
  }

  return {
    ...empty,
    subject: asString(claims.sub),
    username: asString(claims.preferred_username),
    clientId: asString(claims.azp) ?? asString(claims.client_id),
    sessionState: asString(claims.session_state),
    issuer: asString(claims.iss),
    roles: asRoles(claims.realm_access),
    issuedAt: asIsoDate(claims.iat),
    expiresAt: asIsoDate(claims.exp),
  };
}
