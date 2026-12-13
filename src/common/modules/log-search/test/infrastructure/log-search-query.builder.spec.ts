import { estypes } from '@elastic/elasticsearch';
import {
  LogHttpMethodFilter,
  LogKindFilter,
  LogLevelFilter,
  LogSearchCriteria,
  LogSearchFilters,
  LogStreamFilter,
} from '../../domain/log-search-criteria';
import { LOG_SUMMARY_SOURCE_FIELDS } from '../../infrastructure/elasticsearch/log-document.fields';
import {
  ResolvedLogFields,
  resolveLogFields,
} from '../../infrastructure/elasticsearch/log-field.resolver';
import {
  buildLogByIdRequest,
  buildLogFilterClauses,
  buildLogSearchRequest,
  buildLogSort,
} from '../../infrastructure/elasticsearch/log-search-query.builder';
import { dynamicMappingFieldCaps } from '../fake-elasticsearch';

/** Default dynamic mapping: text fields with `.keyword` sub-fields. */
const DYNAMIC: ResolvedLogFields = resolveLogFields(
  dynamicMappingFieldCaps().fields,
);

/** An index template that maps every string as keyword. */
const KEYWORD_ONLY: ResolvedLogFields = resolveLogFields(
  Object.fromEntries(
    Object.keys(dynamicMappingFieldCaps().fields)
      .filter((name) => !name.endsWith('.keyword'))
      .map((name) => [
        name,
        { keyword: { type: 'keyword', searchable: true, aggregatable: true } },
      ]),
  ),
);

/** No log index exists yet. */
const UNMAPPED: ResolvedLogFields = resolveLogFields({});

const FROM = new Date('2026-10-07T00:00:00.000Z');
const TO = new Date('2026-10-07T23:59:59.000Z');

function criteria(
  filters: LogSearchFilters,
  overrides: Partial<LogSearchCriteria> = {},
): LogSearchCriteria {
  return { filters, from: FROM, to: TO, limit: 100, after: null, ...overrides };
}

function filterOf(
  request: estypes.SearchRequest,
): estypes.QueryDslQueryContainer[] {
  const filter = request.query?.bool?.filter;
  return Array.isArray(filter) ? filter : [];
}

const RANGE = {
  range: {
    '@timestamp': {
      gte: '2026-10-07T00:00:00.000Z',
      lte: '2026-10-07T23:59:59.000Z',
      format: 'strict_date_optional_time',
    },
  },
};

describe('log search query builder', () => {
  describe('basic search — one exact filter is a term on the keyword field', () => {
    it.each<[string, LogSearchFilters, string, string]>([
      [
        'traceId',
        { traceId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33' },
        'traceId.keyword',
        '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33',
      ],
      ['requestId', { requestId: 'req-456' }, 'requestId.keyword', 'req-456'],
      [
        'correlationId',
        { correlationId: 'corr-1' },
        'correlationId.keyword',
        'corr-1',
      ],
      ['service', { service: 'gateway' }, 'service.keyword', 'gateway'],
      [
        'environment',
        { environment: 'production' },
        'env.keyword',
        'production',
      ],
      [
        'operation',
        { operation: 'gateway_searchLogs' },
        'http.operation.keyword',
        'gateway_searchLogs',
      ],
      ['coreApp', { coreApp: 'payment' }, 'core.app.keyword', 'payment'],
      [
        'username',
        { username: 'example-user' },
        'auth.username.keyword',
        'example-user',
      ],
      [
        'productSlug',
        { productSlug: 'example-product' },
        'platform.productSlug.keyword',
        'example-product',
      ],
      [
        'chainSlug',
        { chainSlug: 'main' },
        'platform.chainSlug.keyword',
        'main',
      ],
    ])('%s', (_name, filters, field, value) => {
      expect(buildLogFilterClauses({ filters, fields: DYNAMIC })).toEqual([
        { term: { [field]: value } },
      ]);
    });

    it('level matches the stored lowercase value', () => {
      expect(
        buildLogFilterClauses({
          filters: { level: LogLevelFilter.ERROR },
          fields: DYNAMIC,
        }),
      ).toEqual([{ term: { 'level.keyword': 'error' } }]);
    });

    it('kind, stream and method match exactly', () => {
      expect(
        buildLogFilterClauses({
          filters: {
            kind: LogKindFilter.CORE,
            stream: LogStreamFilter.OUTBOUND,
            method: LogHttpMethodFilter.POST,
          },
          fields: DYNAMIC,
        }),
      ).toEqual([
        { term: { 'kind.keyword': 'CORE' } },
        { term: { 'stream.keyword': 'outbound' } },
        { term: { 'http.method.keyword': 'POST' } },
      ]);
    });

    it('statusCode is a numeric term on http.status', () => {
      expect(
        buildLogFilterClauses({
          filters: { statusCode: 500 },
          fields: DYNAMIC,
        }),
      ).toEqual([{ term: { 'http.status': 500 } }]);
    });

    it('never uses match for traceId', () => {
      const [clause] = buildLogFilterClauses({
        filters: { traceId: 'abc-123' },
        fields: DYNAMIC,
      });

      expect(clause).not.toHaveProperty('match');
      expect(clause).toEqual({ term: { 'traceId.keyword': 'abc-123' } });
    });

    it('no filter adds no clause', () => {
      expect(buildLogFilterClauses({ filters: {}, fields: DYNAMIC })).toEqual(
        [],
      );
    });

    it('a filter left undefined adds no clause', () => {
      expect(
        buildLogFilterClauses({
          filters: { traceId: undefined, statusCode: undefined },
          fields: DYNAMIC,
        }),
      ).toEqual([]);
    });
  });

  describe('combined search — every filter is ANDed in bool.filter', () => {
    it('service + level', () => {
      expect(
        buildLogFilterClauses({
          filters: { service: 'payment', level: LogLevelFilter.ERROR },
          fields: DYNAMIC,
        }),
      ).toEqual([
        { term: { 'service.keyword': 'payment' } },
        { term: { 'level.keyword': 'error' } },
      ]);
    });

    it('service + level + statusCode', () => {
      expect(
        buildLogFilterClauses({
          filters: {
            service: 'payment',
            level: LogLevelFilter.ERROR,
            statusCode: 500,
          },
          fields: DYNAMIC,
        }),
      ).toEqual([
        { term: { 'service.keyword': 'payment' } },
        { term: { 'level.keyword': 'error' } },
        { term: { 'http.status': 500 } },
      ]);
    });

    it('traceId + time range', () => {
      const request = buildLogSearchRequest({
        criteria: criteria({ traceId: 'abc-123' }),
        fields: DYNAMIC,
        index: 'nest_infra_gateway-*',
        timeoutMs: 5000,
      });

      expect(request.query).toEqual({
        bool: { filter: [{ term: { 'traceId.keyword': 'abc-123' } }, RANGE] },
      });
    });

    it('structured filters + free text', () => {
      const clauses = buildLogFilterClauses({
        filters: {
          service: 'payment',
          level: LogLevelFilter.ERROR,
          search: 'RabbitMQ',
        },
        fields: DYNAMIC,
      });

      expect(clauses).toHaveLength(3);
      expect(clauses[2]).toHaveProperty('multi_match');
    });
  });

  describe('free text', () => {
    it('search=RabbitMQ is a multi_match on the error, url and operation only', () => {
      expect(
        buildLogFilterClauses({
          filters: { search: 'RabbitMQ' },
          fields: DYNAMIC,
        }),
      ).toEqual([
        {
          multi_match: {
            query: 'RabbitMQ',
            fields: ['http.error', 'http.url', 'http.operation'],
            operator: 'and',
            lenient: true,
          },
        },
      ]);
    });

    it('never searches without an explicit field list (which would mean every field)', () => {
      for (const fields of [DYNAMIC, KEYWORD_ONLY, UNMAPPED]) {
        const [clause] = buildLogFilterClauses({
          filters: { search: 'connection failed' },
          fields,
        });
        expect(clause.multi_match?.fields).toHaveLength(3);
      }
    });

    it('uses no wildcard, regexp or query_string anywhere', () => {
      const request = buildLogSearchRequest({
        criteria: criteria({
          search: 'connection failed',
          path: '/api/payment',
          message: 'timeout',
        }),
        fields: DYNAMIC,
        index: 'nest_infra_gateway-*',
        timeoutMs: 5000,
      });
      const json = JSON.stringify(request);

      expect(json).not.toMatch(/"(wildcard|regexp|query_string|fuzzy)"/);
    });

    it('message is a match with operator and on http.error', () => {
      expect(
        buildLogFilterClauses({
          filters: { message: 'connection failed' },
          fields: DYNAMIC,
        }),
      ).toEqual([
        {
          match: {
            'http.error': { query: 'connection failed', operator: 'and' },
          },
        },
      ]);
    });

    it('path is a phrase inside the url', () => {
      expect(
        buildLogFilterClauses({
          filters: { path: '/api/payment' },
          fields: DYNAMIC,
        }),
      ).toEqual([{ match_phrase: { 'http.url': '/api/payment' } }]);
    });
  });

  describe('when the index template maps strings as keyword', () => {
    it('exact filters use the field itself', () => {
      expect(
        buildLogFilterClauses({
          filters: { traceId: 'abc-1', level: LogLevelFilter.WARN },
          fields: KEYWORD_ONLY,
        }),
      ).toEqual([{ term: { traceId: 'abc-1' } }, { term: { level: 'warn' } }]);
    });

    it('path becomes a prefix, never a leading wildcard', () => {
      expect(
        buildLogFilterClauses({
          filters: { path: '/v1/example-product' },
          fields: KEYWORD_ONLY,
        }),
      ).toEqual([{ prefix: { 'http.url': '/v1/example-product' } }]);
    });

    it('message and search fall back to exact matches', () => {
      expect(
        buildLogFilterClauses({
          filters: { message: 'boom', search: 'boom' },
          fields: KEYWORD_ONLY,
        }),
      ).toEqual([
        { term: { 'http.error': 'boom' } },
        {
          multi_match: {
            query: 'boom',
            fields: ['http.error', 'http.url', 'http.operation'],
            operator: 'and',
            lenient: true,
          },
        },
      ]);
    });
  });

  describe('when a field is mapped as text only', () => {
    it('an exact filter becomes match_phrase rather than a term that cannot match', () => {
      const fields = resolveLogFields({
        traceId: {
          text: { type: 'text', searchable: true, aggregatable: false },
        },
      });

      expect(
        buildLogFilterClauses({ filters: { traceId: 'abc-1' }, fields }),
      ).toEqual([{ match_phrase: { traceId: 'abc-1' } }]);
    });
  });

  describe('when no log index exists yet', () => {
    it('keeps a term on the raw field, which matches nothing', () => {
      expect(
        buildLogFilterClauses({
          filters: { traceId: 'abc-1', path: '/x', message: 'boom' },
          fields: UNMAPPED,
        }),
      ).toEqual([
        { term: { traceId: 'abc-1' } },
        { term: { 'http.url': '/x' } },
        { term: { 'http.error': 'boom' } },
      ]);
    });
  });

  describe('sort', () => {
    it('is @timestamp desc (as strings) then the requestId keyword', () => {
      expect(buildLogSort(DYNAMIC)).toEqual([
        {
          '@timestamp': {
            order: 'desc',
            format: 'strict_date_optional_time_nanos',
            unmapped_type: 'date',
          },
        },
        { 'requestId.keyword': { order: 'asc', unmapped_type: 'keyword' } },
      ]);
    });

    it('uses requestId itself when it is a keyword', () => {
      expect(buildLogSort(KEYWORD_ONLY)[1]).toEqual({
        requestId: { order: 'asc', unmapped_type: 'keyword' },
      });
    });

    it('keeps two sort values even before any index exists', () => {
      expect(buildLogSort(UNMAPPED)[1]).toEqual({
        'requestId.keyword': { order: 'asc', unmapped_type: 'keyword' },
      });
    });
  });

  describe('search request', () => {
    const request = buildLogSearchRequest({
      criteria: criteria({ statusCode: 500 }, { limit: 50 }),
      fields: DYNAMIC,
      index: 'nest_infra_gateway-*',
      timeoutMs: 4000,
    });

    it('targets the log index pattern only', () => {
      expect(request.index).toBe('nest_infra_gateway-*');
    });

    it('asks for one record more than the page, to know whether another page exists', () => {
      expect(request.size).toBe(51);
    });

    it('always applies the time window', () => {
      expect(filterOf(request)).toContainEqual(RANGE);
    });

    it('returns only the summary fields, counts nothing and refuses partial results', () => {
      expect(request._source).toEqual({
        includes: [...LOG_SUMMARY_SOURCE_FIELDS],
      });
      expect(request.track_total_hits).toBe(false);
      expect(request.allow_partial_search_results).toBe(false);
    });

    it('bounds Elasticsearch’s own work by the timeout', () => {
      expect(request.timeout).toBe('4000ms');
    });

    it('tolerates a missing daily index', () => {
      expect(request.ignore_unavailable).toBe(true);
      expect(request.allow_no_indices).toBe(true);
    });

    it('has no search_after on the first page', () => {
      expect(request).not.toHaveProperty('search_after');
    });

    it('continues after the cursor sort values on a next page', () => {
      const next = buildLogSearchRequest({
        criteria: criteria(
          {},
          { after: ['2026-10-07T10:32:11.123Z', 'req-1'] },
        ),
        fields: DYNAMIC,
        index: 'nest_infra_gateway-*',
        timeoutMs: 4000,
      });

      expect(next.search_after).toEqual(['2026-10-07T10:32:11.123Z', 'req-1']);
    });

    it('does not change the criteria it was given', () => {
      const given = criteria({ traceId: 'abc-1' });
      const snapshot = structuredClone(given);

      buildLogSearchRequest({
        criteria: given,
        fields: DYNAMIC,
        index: 'nest_infra_gateway-*',
        timeoutMs: 4000,
      });

      expect(given).toEqual(snapshot);
    });
  });

  describe('by-id request', () => {
    it('is an ids query over the log indices, one record, without the session id', () => {
      expect(
        buildLogByIdRequest({
          id: 'pX3-PZIBm5d0kPqVQ1aZ',
          index: 'nest_infra_gateway-*',
          timeoutMs: 5000,
        }),
      ).toEqual({
        index: 'nest_infra_gateway-*',
        query: { ids: { values: ['pX3-PZIBm5d0kPqVQ1aZ'] } },
        size: 1,
        _source: { excludes: ['auth.sessionState'] },
        track_total_hits: false,
        timeout: '5000ms',
        allow_partial_search_results: false,
        ignore_unavailable: true,
        allow_no_indices: true,
      });
    });
  });
});
