import { enrichFromRequest } from '../infrastructure/enrichment/request.enricher';

function makeToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString(
    'base64url',
  );
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

describe('enrichFromRequest', () => {
  it('ip, user-agent, auth va platform ro por mikone', () => {
    const context = enrichFromRequest(
      {
        headers: {
          'x-forwarded-for': '203.0.113.9, 10.254.0.1',
          'user-agent': 'jest',
          authorization: `Bearer ${makeToken({ sub: 'user-1', azp: 'nest-web' })}`,
        },
        platform: {
          product: { id: 'p-1', slug: 'example-product' },
          chain: { id: 'c-1', slug: 'example-chain' },
        },
      },
      'corr-1',
    );

    expect(context.correlationId).toBe('corr-1');
    expect(context.client).toEqual({
      ip: '203.0.113.9',
      forwardedFor: '203.0.113.9, 10.254.0.1',
      userAgent: 'jest',
    });
    expect(context.auth).toMatchObject({
      subject: 'user-1',
      clientId: 'nest-web',
    });
    expect(context.platform).toEqual({
      productId: 'p-1',
      productSlug: 'example-product',
      chainId: 'c-1',
      chainSlug: 'example-chain',
    });
  });

  it('platform nadarad → null, bedune throw', () => {
    const context = enrichFromRequest({ headers: {} }, 'corr-2');
    expect(context.platform).toBeNull();
    expect(context.auth).toBeNull();
  });

  it('req-e khali ro handle mikone', () => {
    const context = enrichFromRequest({}, 'corr-3');
    expect(context.client.ip).toBeNull();
    expect(context.platform).toBeNull();
  });

  it('vaghti token parse nemishe az req.user.sub estefade mikone', () => {
    const context = enrichFromRequest(
      { headers: { authorization: 'Bearer broken' }, user: { sub: 'kc-user' } },
      'corr-4',
    );
    expect(context.auth?.subject).toBe('kc-user');
  });

  it('platform-e nesfe ro ba null por mikone', () => {
    const context = enrichFromRequest(
      { headers: {}, platform: { product: { id: 'p-1', slug: 'example-product' } } },
      'corr-5',
    );
    expect(context.platform).toEqual({
      productId: 'p-1',
      productSlug: 'example-product',
      chainId: null,
      chainSlug: null,
    });
  });
});
