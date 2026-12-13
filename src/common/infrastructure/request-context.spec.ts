import {
  currentActorId,
  requestContext,
} from './request-context';

function runWithUser<T>(
  user: Record<string, unknown> | undefined,
  fn: () => T,
) {
  return requestContext.run(
    { correlationId: 'c-1', startedAt: 0, req: { user } },
    fn,
  );
}

describe('currentActorId', () => {
  it('is the token uid as text inside a request', () => {
    expect(runWithUser({ uid: 1245 }, currentActorId)).toBe('1245');
  });

  it('reads req.user at call time, because the guard fills it after the context opens', () => {
    const req: { user?: { uid?: number } } = {};
    const result = requestContext.run(
      { correlationId: 'c-1', startedAt: 0, req },
      () => {
        const before = currentActorId();
        req.user = { uid: 7 };
        return [before, currentActorId()];
      },
    );

    expect(result).toEqual([null, '7']);
  });

  it.each([undefined, {}, { uid: null }, { uid: '' }])(
    'is null when the user has no uid (%j)',
    (user) => {
      expect(runWithUser(user, currentActorId)).toBeNull();
    },
  );

  it('is null outside a request', () => {
    expect(currentActorId()).toBeNull();
  });
});
