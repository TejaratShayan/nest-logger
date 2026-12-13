import { maskLogBody } from '../infrastructure/masking/log-body.masker';

const OPTIONS = { maxBytes: 1024 };

describe('maskLogBody', () => {
  it('null va undefined → null', () => {
    expect(maskLogBody(null, OPTIONS)).toBeNull();
    expect(maskLogBody(undefined, OPTIONS)).toBeNull();
  });

  it('field-haye hassas ro mask mikone', () => {
    const masked = maskLogBody(
      { username: 'demo-user', password: 'secret', access_token: 'abc' },
      OPTIONS,
    ) as Record<string, unknown>;

    expect(masked.username).toBe('demo-user');
    expect(masked.password).not.toBe('secret');
    expect(masked.access_token).not.toBe('abc');
  });

  it('object-e vorudi ro taghir nemide', () => {
    const original = {
      password: 'secret',
      nested: { authorization: 'Bearer x' },
    };
    maskLogBody(original, OPTIONS);
    expect(original.password).toBe('secret');
    expect(original.nested.authorization).toBe('Bearer x');
  });

  it('body-e multipart ro nemifreste', () => {
    expect(
      maskLogBody(
        { file: 'x' },
        { maxBytes: 1024, contentType: 'multipart/form-data; boundary=--x' },
      ),
    ).toEqual({ skipped: 'multipart' });
  });

  it('body-e bozorg ro truncate mikone', () => {
    const big = { data: 'x'.repeat(4000) };
    expect(maskLogBody(big, { maxBytes: 100 })).toMatchObject({
      truncated: true,
    });
  });

  it('meghdar-e gheyre-clone-shodani → unserializable', () => {
    const notCloneable = { fn: () => undefined };
    expect(maskLogBody(notCloneable, OPTIONS)).toEqual({
      unserializable: true,
    });
  });

  it('masks the app-config secret in GraphQL variables at any depth, leaving other fields', () => {
    const body = {
      query: 'mutation { gateway_updateAppConfig }',
      variables: {
        type: 'GATEWAY_AUTH',
        config: { client_id: 'cid', secret: 'plain-secret' },
      },
      list: [{ secret: 'in-array' }],
    };

    const masked = maskLogBody(body, OPTIONS) as typeof body;

    expect(masked.variables.config).toEqual({
      client_id: 'cid',
      secret: '*******',
    });
    expect(masked.list[0].secret).toBe('*******');
    expect(body.variables.config.secret).toBe('plain-secret');
  });

  it('leaves a null secret null', () => {
    expect(maskLogBody({ secret: null }, OPTIONS)).toEqual({ secret: null });
  });

  it('scalar ro dast nemizane va string-e bozorg ro truncate mikone', () => {
    expect(maskLogBody(42, OPTIONS)).toBe(42);
    expect(maskLogBody('short', OPTIONS)).toBe('short');
    expect(maskLogBody('x'.repeat(500), { maxBytes: 100 })).toMatchObject({
      truncated: true,
    });
  });
});
