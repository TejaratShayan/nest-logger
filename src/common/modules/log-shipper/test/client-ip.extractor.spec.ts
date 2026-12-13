import {
  extractClientIp,
  extractUserAgent,
  normalizeIp,
} from '../infrastructure/enrichment/client-ip.extractor';

describe('normalizeIp', () => {
  it('prefix-e IPv4-mapped ro hazf mikone', () => {
    expect(normalizeIp('::ffff:10.254.0.1')).toBe('10.254.0.1');
  });

  it('port ro az IPv4 hazf mikone', () => {
    expect(normalizeIp('203.0.113.9:51234')).toBe('203.0.113.9');
  });

  it('bracket-e IPv6 ro hazf mikone va port-e IPv6 ro dast nemizane', () => {
    expect(normalizeIp('[2001:db8::1]')).toBe('2001:db8::1');
    expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
  });

  it('meghdar-e khali → null', () => {
    expect(normalizeIp('   ')).toBeNull();
  });
});

describe('extractClientIp', () => {
  it('aval-in hop-e public az x-forwarded-for ro barmigardune', () => {
    const ip = extractClientIp({
      'x-forwarded-for': '203.0.113.9, 10.254.0.1, 172.31.254.2',
    });
    expect(ip).toBe('203.0.113.9');
  });

  it('vaghti hame hop-ha private and, aval-in ro barmigardune', () => {
    const ip = extractClientIp({ 'x-forwarded-for': '10.254.0.1, 192.168.254.3' });
    expect(ip).toBe('10.254.0.1');
  });

  it('x-forwarded-for-e tak-meghdari', () => {
    expect(extractClientIp({ 'x-forwarded-for': '198.51.100.7' })).toBe(
      '198.51.100.7',
    );
  });

  it('be x-real-ip fallback mikone', () => {
    expect(extractClientIp({ 'x-real-ip': '198.51.100.8' })).toBe(
      '198.51.100.8',
    );
  });

  it('be req.ip fallback mikone', () => {
    expect(extractClientIp({}, '::ffff:198.51.100.9')).toBe('198.51.100.9');
  });

  it('be remoteAddress fallback mikone', () => {
    expect(extractClientIp({}, undefined, '198.51.100.10')).toBe(
      '198.51.100.10',
    );
  });

  it('hich manba-i nist → null', () => {
    expect(extractClientIp({})).toBeNull();
  });

  it('header-e array-i ro handle mikone', () => {
    expect(
      extractClientIp({ 'x-forwarded-for': ['203.0.113.9', '10.254.0.1'] }),
    ).toBe('203.0.113.9');
  });
});

describe('extractUserAgent', () => {
  it('user-agent ro barmigardune va nabudanesh → null', () => {
    expect(extractUserAgent({ 'user-agent': 'jest' })).toBe('jest');
    expect(extractUserAgent({})).toBeNull();
  });
});
