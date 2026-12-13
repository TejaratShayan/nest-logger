import {
  extractAuth,
  fingerprintToken,
} from '../infrastructure/enrichment/jwt-claims.extractor';

function makeToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString(
    'base64url',
  );
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature`;
}

describe('extractAuth', () => {
  it('header nadarad → null', () => {
    expect(extractAuth(undefined)).toBeNull();
    expect(extractAuth('   ')).toBeNull();
  });

  it('claim-haye token ro map mikone', () => {
    const token = makeToken({
      sub: 'user-1',
      preferred_username: 'demo-user',
      azp: 'nest-web',
      session_state: 'sess-1',
      iss: 'https://identity.example/realms/demo',
      iat: 1700000000,
      exp: 1700003600,
      realm_access: { roles: ['member', 'admin'] },
    });

    const auth = extractAuth(`Bearer ${token}`);

    expect(auth).toMatchObject({
      present: true,
      scheme: 'Bearer',
      subject: 'user-1',
      username: 'demo-user',
      clientId: 'nest-web',
      sessionState: 'sess-1',
      issuer: 'https://identity.example/realms/demo',
      roles: ['member', 'admin'],
      issuedAt: new Date(1700000000 * 1000).toISOString(),
      expiresAt: new Date(1700003600 * 1000).toISOString(),
    });
  });

  it('vaghti azp nist az client_id estefade mikone', () => {
    const auth = extractAuth(
      `Bearer ${makeToken({ client_id: 'nest-mobile' })}`,
    );
    expect(auth?.clientId).toBe('nest-mobile');
  });

  it('token-e kharab → present:true ba claim-haye null, bedune throw', () => {
    const auth = extractAuth('Bearer not-a-jwt');
    expect(auth).toMatchObject({
      present: true,
      subject: null,
      clientId: null,
      roles: [],
    });
    expect(auth?.tokenFingerprint).toHaveLength(16);
  });

  it('payload-e non-JSON → claim-haye null', () => {
    const auth = extractAuth('Bearer aaa.bbb.ccc');
    expect(auth?.present).toBe(true);
    expect(auth?.subject).toBeNull();
  });

  it('roles-e gheyre-array ro ignore mikone', () => {
    const auth = extractAuth(
      `Bearer ${makeToken({ realm_access: { roles: 'admin' } })}`,
    );
    expect(auth?.roles).toEqual([]);
  });

  it('token-e kham hargez to khoruji nist', () => {
    const token = makeToken({ sub: 'user-1' });
    const auth = extractAuth(`Bearer ${token}`);
    expect(JSON.stringify(auth)).not.toContain(token);
  });
});

describe('fingerprintToken', () => {
  it('paydar, 16 karakter, va prefix-e token nist', () => {
    const token = 'eyJhbGciOiJSUzI1NiJ9.payload.sig';
    const fingerprint = fingerprintToken(token);
    expect(fingerprint).toHaveLength(16);
    expect(fingerprint).toBe(fingerprintToken(token));
    expect(token.startsWith(fingerprint)).toBe(false);
  });
});
