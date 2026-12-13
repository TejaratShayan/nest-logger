import { Logger } from '@nestjs/common';
import { isErrorLogged } from '@nest-infra/exception';
import { LogLevelFilter } from '../../domain/log-search-criteria';
import { LogSearchException } from '../../exceptions/log-search.exception';
import { ElasticsearchLogConnection } from '../../infrastructure/elasticsearch/elasticsearch-log-connection';
import { ElasticsearchLogSearchGateway } from '../../infrastructure/elasticsearch/elasticsearch-log-search.gateway';
import { LogFieldResolver } from '../../infrastructure/elasticsearch/log-field.resolver';
import {
  FakeElasticsearch,
  searchAnswer,
  startFakeElasticsearch,
} from '../fake-elasticsearch';
import {
  devKeyOf,
  makeConfig,
} from '../helpers';

vi.setConfig({ testTimeout: 20000 });

const FROM = new Date('2026-10-07T00:00:00.000Z');
const TO = new Date('2026-10-07T23:59:59.000Z');

function storedHit(
  id: string,
  sort: Array<string | null>,
): Record<string, unknown> {
  return {
    _index: 'nest_infra_gateway-2026.10.07',
    _id: id,
    _score: null,
    _source: {
      '@timestamp': sort[0],
      timestamp: sort[0],
      level: 'error',
      service: 'gateway',
      env: 'production',
      traceId: 'trace-1',
      requestId: sort[1],
      http: {
        method: 'POST',
        url: '/v1/example-product/main/payment',
        status: 500,
        error: 'RabbitMQ connection failed',
      },
    },
    sort,
  };
}

describe('ElasticsearchLogSearchGateway (real client, fake Elasticsearch over HTTP)', () => {
  let es: FakeElasticsearch;
  const connections: ElasticsearchLogConnection[] = [];

  function gatewayFor(
    url: string,
    overrides: Record<string, string | number> = {},
  ): ElasticsearchLogSearchGateway {
    const config = makeConfig({
      GATEWAY_ELASTICSEARCH_URL: url,
      GATEWAY_ELASTICSEARCH_USERNAME: 'reader',
      GATEWAY_ELASTICSEARCH_PASSWORD: 'secret',
      GATEWAY_ELASTICSEARCH_TIMEOUT_MS: 1000,
      ...overrides,
    });
    const connection = new ElasticsearchLogConnection(config);
    connections.push(connection);
    return new ElasticsearchLogSearchGateway(
      connection,
      new LogFieldResolver(),
      config,
    );
  }

  beforeAll(async () => {
    es = await startFakeElasticsearch();
  });

  beforeEach(() => {
    es.requests.length = 0;
    es.onSearch = () => ({ body: searchAnswer([]) });
    es.onFieldCaps = () => ({
      body: {
        indices: ['nest_infra_gateway-2026.10.07'],
        fields: {
          traceId: {
            text: { type: 'text', searchable: true, aggregatable: false },
          },
          'traceId.keyword': {
            keyword: { type: 'keyword', searchable: true, aggregatable: true },
          },
          level: {
            keyword: { type: 'keyword', searchable: true, aggregatable: true },
          },
          'requestId.keyword': {
            keyword: { type: 'keyword', searchable: true, aggregatable: true },
          },
        },
      },
    });
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await Promise.all(connections.map((c) => c.onModuleDestroy()));
    await es.stop();
  });

  describe('search', () => {
    it('sends the built query to <prefix>-*/_search with the credentials and maps the page', async () => {
      es.onSearch = () => ({
        body: searchAnswer([
          storedHit('a', ['2026-10-07T10:00:02.000Z', 'r2']),
          storedHit('b', ['2026-10-07T10:00:01.000Z', 'r1']),
        ]),
      });
      const gateway = gatewayFor(es.url);

      const result = await gateway.search({
        filters: { traceId: 'trace-1', level: LogLevelFilter.ERROR },
        from: FROM,
        to: TO,
        limit: 10,
        after: null,
      });

      expect(result.nextSort).toBeNull();
      expect(result.items.map((item) => item.id)).toEqual(['a', 'b']);
      expect(result.items[0]).toMatchObject({
        traceId: 'trace-1',
        statusCode: 500,
        message: 'RabbitMQ connection failed',
      });

      const search = es.requests.find((r) => r.path.endsWith('/_search'));
      expect(search?.path).toBe('/nest_infra_gateway-*/_search');
      expect(search?.method).toBe('POST');
      expect(search?.headers.authorization).toBe(
        `Basic ${Buffer.from('reader:secret').toString('base64')}`,
      );
      expect(search?.body).toMatchObject({
        size: 11,
        query: {
          bool: {
            filter: [
              { term: { 'traceId.keyword': 'trace-1' } },
              { term: { level: 'error' } },
              {
                range: {
                  '@timestamp': {
                    gte: FROM.toISOString(),
                    lte: TO.toISOString(),
                  },
                },
              },
            ],
          },
        },
      });
      // ignore_unavailable / allow_no_indices travel as query string parameters.
      expect(search?.query.get('ignore_unavailable')).toBe('true');
    });

    it('asks _field_caps first, over the same index pattern', async () => {
      const gateway = gatewayFor(es.url);

      await gateway.search({
        filters: {},
        from: FROM,
        to: TO,
        limit: 10,
        after: null,
      });

      expect(es.requests[0].path).toBe('/nest_infra_gateway-*/_field_caps');
      expect(es.requests[1].path).toBe('/nest_infra_gateway-*/_search');
    });

    it('reports hasMore with the sort of the page’s last record when one more came back', async () => {
      es.onSearch = () => ({
        body: searchAnswer([
          storedHit('a', ['2026-10-07T10:00:03.000Z', 'r3']),
          storedHit('b', ['2026-10-07T10:00:02.000Z', 'r2']),
          storedHit('c', ['2026-10-07T10:00:01.000Z', 'r1']),
        ]),
      });
      const gateway = gatewayFor(es.url);

      const result = await gateway.search({
        filters: {},
        from: FROM,
        to: TO,
        limit: 2,
        after: null,
      });

      expect(result.items.map((item) => item.id)).toEqual(['a', 'b']);
      expect(result.nextSort).toEqual(['2026-10-07T10:00:02.000Z', 'r2']);
    });

    it('continues after the given sort values', async () => {
      const gateway = gatewayFor(es.url);

      await gateway.search({
        filters: {},
        from: FROM,
        to: TO,
        limit: 2,
        after: ['2026-10-07T10:00:02.000Z', 'r2'],
      });

      const search = es.requests.find((r) => r.path.endsWith('/_search'));
      expect(search?.body).toMatchObject({
        search_after: ['2026-10-07T10:00:02.000Z', 'r2'],
      });
    });

    it('answers LOG_1004 without calling anything when not configured', async () => {
      const gateway = gatewayFor('');

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1004');
      expect(es.requests).toHaveLength(0);
    });

    it('timeout → LOG_1006, logged once with its stack and marked', async () => {
      es.onSearch = () => ({ body: searchAnswer([]), delayMs: 3000 });
      const error = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => undefined);
      const gateway = gatewayFor(es.url, {
        GATEWAY_ELASTICSEARCH_TIMEOUT_MS: 200,
      });

      const failure = await gateway
        .search({ filters: {}, from: FROM, to: TO, limit: 1, after: null })
        .catch((e: unknown) => e);

      expect(failure).toBeInstanceOf(LogSearchException);
      await expect(devKeyOf(Promise.reject(failure))).resolves.toBe('LOG_1006');
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0][0]).toContain('TimeoutError');
      expect(error.mock.calls[0][1]).toEqual(
        expect.stringContaining('TimeoutError'),
      );
    });

    it('connection failure → LOG_1005, without the url in the answer', async () => {
      const gateway = gatewayFor('http://127.0.0.1:1');

      const failure = await gateway
        .search({ filters: {}, from: FROM, to: TO, limit: 1, after: null })
        .catch((e: unknown) => e);

      await expect(devKeyOf(Promise.reject(failure))).resolves.toBe('LOG_1005');
      expect(
        JSON.stringify(
          failure instanceof LogSearchException
            ? failure.getResponse()
            : failure,
        ),
      ).not.toContain('127.0.0.1');
    });

    it('an Elasticsearch error answer → LOG_1002', async () => {
      es.onSearch = () => ({
        status: 500,
        body: {
          error: {
            type: 'search_phase_execution_exception',
            reason: 'all shards failed',
          },
          status: 500,
        },
      });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1002');
    });

    it('a field caps error answer → LOG_1002 as well', async () => {
      es.onFieldCaps = () => ({ status: 503, body: { error: 'unavailable' } });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1002');
    });

    it('a body that is not JSON → LOG_1019', async () => {
      es.onSearch = () => ({ raw: '{"hits": [broken' });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1019');
    });

    it('a server that is not Elasticsearch → LOG_1019', async () => {
      es.onSearch = () => ({ body: searchAnswer([]), product: false });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1019');
    });

    it('JSON that is not a search result → LOG_1007', async () => {
      es.onSearch = () => ({ body: { acknowledged: true } });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1007');
    });

    it('an HTML page served as text → LOG_1007', async () => {
      es.onSearch = () => ({
        raw: '<html>502</html>',
        contentType: 'text/html',
      });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1007');
    });

    it('a next page without sort values → LOG_1018', async () => {
      es.onSearch = () => ({
        body: searchAnswer([
          { _id: 'a', _source: {} },
          { _id: 'b', _source: {} },
        ]),
      });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1018');
    });

    it('a search Elasticsearch cut at its time limit → LOG_1014', async () => {
      es.onSearch = () => ({ body: searchAnswer([], { timed_out: true }) });
      const gateway = gatewayFor(es.url);

      await expect(
        devKeyOf(
          gateway.search({
            filters: {},
            from: FROM,
            to: TO,
            limit: 1,
            after: null,
          }),
        ),
      ).resolves.toBe('LOG_1014');
    });

    it('a programming error inside the call goes on unchanged and unmarked', async () => {
      const gateway = gatewayFor(es.url);
      const bug = new TypeError('resolver blew up');
      vi.spyOn(LogFieldResolver.prototype, 'resolve').mockRejectedValue(bug);

      const failure = await gateway
        .search({ filters: {}, from: FROM, to: TO, limit: 1, after: null })
        .catch((e: unknown) => e);

      expect(failure).toBe(bug);
      expect(isErrorLogged(bug)).toBe(false);
    });
  });

  describe('findById', () => {
    it('reads the record with an ids query over the log indices and masks it', async () => {
      es.onSearch = () => ({
        body: searchAnswer([
          {
            _id: 'doc-1',
            _source: {
              traceId: 'trace-1',
              http: { requestBody: { password: 'hunter2', amount: 1 } },
            },
          },
        ]),
      });
      const gateway = gatewayFor(es.url);

      const entry = await gateway.findById('doc-1');

      expect(entry).toMatchObject({
        id: 'doc-1',
        traceId: 'trace-1',
        requestBody: { password: '*******', amount: 1 },
      });
      const search = es.requests.find((r) => r.path.endsWith('/_search'));
      expect(search?.path).toBe('/nest_infra_gateway-*/_search');
      expect(search?.body).toMatchObject({
        query: { ids: { values: ['doc-1'] } },
        size: 1,
      });
    });

    it('answers null when no log document has the id', async () => {
      const gateway = gatewayFor(es.url);

      await expect(gateway.findById('missing')).resolves.toBeNull();
    });

    it('answers LOG_1004 when not configured', async () => {
      await expect(devKeyOf(gatewayFor('').findById('doc-1'))).resolves.toBe(
        'LOG_1004',
      );
    });

    it('timeout → LOG_1006', async () => {
      es.onSearch = () => ({ body: searchAnswer([]), delayMs: 3000 });
      const gateway = gatewayFor(es.url, {
        GATEWAY_ELASTICSEARCH_TIMEOUT_MS: 200,
      });

      await expect(devKeyOf(gateway.findById('doc-1'))).resolves.toBe(
        'LOG_1006',
      );
    });

    it('connection failure → LOG_1005', async () => {
      await expect(
        devKeyOf(gatewayFor('http://127.0.0.1:1').findById('doc-1')),
      ).resolves.toBe('LOG_1005');
    });

    it('invalid response → LOG_1007', async () => {
      es.onSearch = () => ({ body: { hits: { hits: [{ _id: 7 }] } } });

      await expect(
        devKeyOf(gatewayFor(es.url).findById('doc-1')),
      ).resolves.toBe('LOG_1007');
    });
  });
});
