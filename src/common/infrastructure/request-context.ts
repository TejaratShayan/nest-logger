import type { SpanContext } from '@opentelemetry/api';
import { AsyncLocalStorage } from 'node:async_hooks';

import { LoggableRequestLike } from '../modules/log-shipper/infrastructure/enrichment/request.enricher';

export interface RequestContextStore {
  correlationId: string;
  span?: SpanContext;
  startedAt: number;
  req: LoggableRequestLike;
  /**
   * Set by whichever adapter shipped the api log for this request, so the
   * middleware's safety-net does not log it a second time.
   */
  logged?: boolean;
}

export const requestContext = new AsyncLocalStorage<RequestContextStore>();

export function currentRequestContext(): RequestContextStore | undefined {
  return requestContext.getStore();
}

/**
 * The id of the user behind the running request (the token's `uid`), as text, for the audit column
 * `createdBy` of a history row. The auth guard fills `req.user` after the context opens, so it is
 * read when asked. Outside a request, or for a token without a `uid`, it is null.
 *
 * @returns The user id, or null when there is no authenticated user.
 *
 * @example
 * currentActorId(); // '1245' inside a request made with a user's token, null in a queue job
 */
export function currentActorId(): string | null {
  const uid = requestContext.getStore()?.req.user?.uid;
  return uid === undefined || uid === null || uid === '' ? null : String(uid);
}

export function markRequestLogged(): void {
  const store = requestContext.getStore();
  if (store) {
    store.logged = true;
  }
}
