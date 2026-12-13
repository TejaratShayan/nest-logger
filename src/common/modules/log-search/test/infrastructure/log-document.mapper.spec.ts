import {
  LogSearchHit,
  mapLogDetail,
  mapLogSummary,
  readLogSearchHits,
} from '../../infrastructure/elasticsearch/log-document.mapper';

/** A record as `ApiLogRecordFactory` builds it and Fluent Bit stores it. */
function storedRecord(): Record<string, unknown> {
  return {
    '@timestamp': '2026-10-07T10:32:11.410Z',
    timestamp: '2026-10-07T10:32:11.123Z',
    service: 'gateway',
    env: 'production',
    level: 'error',
    stream: 'inbound',
    kind: 'REST',
    correlationId: 'trace-1',
    traceId: 'trace-1',
    requestId: 'trace-1',
    http: {
      method: 'POST',
      url: '/v1/example-product/main/items',
      operation: '/v1/:productSlug/:chainSlug/items',
      status: 500,
      durationMs: 182,
      requestBody: {
        amount: 1000,
        password: 'hunter2',
        nested: { access_token: 'eyJ.secret', refresh: 'keep' },
      },
      responseBody: { message: 'کد اعتبار سنجی شما 123456 است' },
      error: 'RabbitMQ connection failed',
    },
    client: {
      ip: '192.0.2.20',
      forwardedFor: '192.0.2.20, 198.51.100.1',
      userAgent: 'Mozilla/5.0',
    },
    auth: {
      present: true,
      scheme: 'Bearer',
      subject: 'sub-1',
      username: 'example-user',
      clientId: 'gateway-panel',
      sessionState: 'kc-session-1',
      issuer: 'https://identity.example/realms/demo',
      roles: ['support-user', 42],
      issuedAt: '2026-10-07T10:00:00.000Z',
      expiresAt: '2026-10-07T10:30:00.000Z',
      tokenFingerprint: '3fa9c2d1e0b4a7f6',
    },
    platform: {
      productId: '42',
      productSlug: 'example-product',
      chainId: '7',
      chainSlug: 'main',
    },
    core: null,
  };
}

function hit(source: Record<string, unknown>): LogSearchHit {
  return { id: 'doc-1', source, sort: null };
}

describe('readLogSearchHits', () => {
  it('reads the hits and their sort values', () => {
    expect(
      readLogSearchHits({
        timed_out: false,
        hits: {
          hits: [
            {
              _id: 'a',
              _index: 'nest_infra_gateway-2026.10.07',
              _source: { level: 'info' },
              sort: ['2026-10-07T10:00:00Z', 'r1'],
            },
            { _id: 'b', _source: {} },
          ],
        },
      }),
    ).toEqual({
      timedOut: false,
      hits: [
        {
          id: 'a',
          source: { level: 'info' },
          sort: ['2026-10-07T10:00:00Z', 'r1'],
        },
        { id: 'b', source: {}, sort: null },
      ],
    });
  });

  it('keeps numeric and null sort values', () => {
    expect(
      readLogSearchHits({
        hits: {
          hits: [{ _id: 'a', _source: {}, sort: [1791369131123, null] }],
        },
      })?.hits[0].sort,
    ).toEqual([1791369131123, null]);
  });

  it('reports a timed-out search', () => {
    expect(readLogSearchHits({ timed_out: true, hits: { hits: [] } })).toEqual({
      timedOut: true,
      hits: [],
    });
  });

  it.each([
    ['a string (an HTML error page)', '<html>502 Bad Gateway</html>'],
    ['null', null],
    ['an array', []],
    ['no hits', { took: 1 }],
    ['hits not an object', { hits: 'none' }],
    ['hits.hits not a list', { hits: { hits: {} } }],
    ['a hit that is not an object', { hits: { hits: ['a'] } }],
    ['a hit without _id', { hits: { hits: [{ _source: {} }] } }],
    ['a numeric _id', { hits: { hits: [{ _id: 1, _source: {} }] } }],
    ['a hit without _source', { hits: { hits: [{ _id: 'a' }] } }],
    [
      'a _source that is a list',
      { hits: { hits: [{ _id: 'a', _source: [] }] } },
    ],
    [
      'a sort that is not a list',
      { hits: { hits: [{ _id: 'a', _source: {}, sort: 'x' }] } },
    ],
    [
      'an object sort value',
      { hits: { hits: [{ _id: 'a', _source: {}, sort: [{}] }] } },
    ],
  ])('refuses %s', (_label, response) => {
    expect(readLogSearchHits(response)).toBeNull();
  });
});

describe('mapLogSummary', () => {
  it('maps the record’s known fields', () => {
    expect(mapLogSummary(hit(storedRecord()))).toEqual({
      id: 'doc-1',
      timestamp: '2026-10-07T10:32:11.123Z',
      indexedAt: '2026-10-07T10:32:11.410Z',
      level: 'error',
      service: 'gateway',
      environment: 'production',
      kind: 'REST',
      stream: 'inbound',
      traceId: 'trace-1',
      requestId: 'trace-1',
      correlationId: 'trace-1',
      method: 'POST',
      path: '/v1/example-product/main/items',
      operation: '/v1/:productSlug/:chainSlug/items',
      statusCode: 500,
      durationMs: 182,
      message: 'RabbitMQ connection failed',
      coreApp: null,
      username: 'example-user',
      productSlug: 'example-product',
      chainSlug: 'main',
    });
  });

  it('falls back to @timestamp when the record has no timestamp', () => {
    const summary = mapLogSummary(
      hit({ '@timestamp': '2026-10-07T10:32:11.410Z' }),
    );

    expect(summary.timestamp).toBe('2026-10-07T10:32:11.410Z');
  });

  it('turns missing and wrongly typed values into null instead of failing', () => {
    const summary = mapLogSummary(
      hit({
        level: 3,
        traceId: '',
        http: { status: '500', durationMs: Number.NaN, url: null },
        auth: 'x',
      }),
    );

    expect(summary).toMatchObject({
      level: null,
      traceId: null,
      statusCode: null,
      durationMs: null,
      path: null,
      username: null,
      timestamp: null,
    });
  });

  it('reads the core app of an outbound call', () => {
    expect(
      mapLogSummary(hit({ kind: 'CORE', core: { app: 'payment' } })).coreApp,
    ).toBe('payment');
  });
});

describe('mapLogDetail', () => {
  const detail = mapLogDetail({
    hit: hit(storedRecord()),
    maxBodyBytes: 32768,
  });

  it('masks the bodies again with the shipping rules', () => {
    expect(detail.requestBody).toEqual({
      amount: 1000,
      password: '*******',
      nested: { access_token: '*******', refresh: 'keep' },
    });
    expect(detail.responseBody).toEqual({
      message: 'کد اعتبار سنجی شما ******* است',
    });
  });

  it('caps an oversized body', () => {
    const big = storedRecord();
    big.http = { requestBody: { blob: 'x'.repeat(5000) } };

    expect(
      mapLogDetail({ hit: hit(big), maxBodyBytes: 1024 }).requestBody,
    ).toEqual({ truncated: true, bytes: expect.any(Number) });
  });

  it('maps the client, token claims and platform', () => {
    expect(detail.client).toEqual({
      ip: '192.0.2.20',
      forwardedFor: '192.0.2.20, 198.51.100.1',
      userAgent: 'Mozilla/5.0',
    });
    expect(detail.auth).toEqual({
      present: true,
      scheme: 'Bearer',
      subject: 'sub-1',
      username: 'example-user',
      clientId: 'gateway-panel',
      issuer: 'https://identity.example/realms/demo',
      roles: ['support-user'],
      issuedAt: '2026-10-07T10:00:00.000Z',
      expiresAt: '2026-10-07T10:30:00.000Z',
      tokenFingerprint: '3fa9c2d1e0b4a7f6',
    });
    expect(detail.platform).toEqual({
      productId: '42',
      productSlug: 'example-product',
      chainId: '7',
      chainSlug: 'main',
    });
    expect(detail.core).toBeNull();
  });

  it('never returns the Keycloak session id or a field it does not know', () => {
    const record = storedRecord();
    record.secretField = 'should not leak';

    const json = JSON.stringify(
      mapLogDetail({ hit: hit(record), maxBodyBytes: 32768 }),
    );

    expect(json).not.toContain('kc-session-1');
    expect(json).not.toContain('should not leak');
    expect(json).not.toContain('hunter2');
    expect(json).not.toContain('eyJ.secret');
  });

  it('maps the core block of an outbound call', () => {
    expect(
      mapLogDetail({
        hit: hit({ core: { app: 'payment', operationType: 'COMMAND' } }),
        maxBodyBytes: 32768,
      }).core,
    ).toEqual({ app: 'payment', operationType: 'COMMAND' });
  });

  it('leaves blocks a record lacks null and its bodies null', () => {
    const empty = mapLogDetail({ hit: hit({}), maxBodyBytes: 32768 });

    expect(empty).toMatchObject({
      client: null,
      auth: null,
      platform: null,
      core: null,
      requestBody: null,
      responseBody: null,
    });
  });

  it('does not change the hit it maps', () => {
    const source = storedRecord();
    const snapshot = structuredClone(source);

    mapLogDetail({ hit: hit(source), maxBodyBytes: 32768 });

    expect(source).toEqual(snapshot);
  });
});
