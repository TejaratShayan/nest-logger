import { errors } from '@elastic/elasticsearch';
import { LogSearchException } from '../../exceptions/log-search.exception';
import {
  describeElasticsearchError,
  translateElasticsearchError,
} from '../../infrastructure/elasticsearch/elasticsearch-error.translator';

function diagnostic(statusCode: number) {
  return {
    body: {
      error: {
        type: 'search_phase_execution_exception',
        reason: 'all shards failed',
      },
      status: statusCode,
    },
    statusCode,
    headers: {},
    warnings: null,
    meta: {
      context: null,
      name: 'gateway-log-search',
      request: {
        params: {
          method: 'POST',
          path: '/nest_infra_gateway-*/_search',
          headers: { authorization: 'Basic c2VjcmV0OnBhc3M=' },
        },
        options: {},
        id: 1,
      },
      connection: null,
      attempts: 0,
      aborted: false,
    },
  };
}

function devKey(error: LogSearchException | null): unknown {
  const response = error?.getResponse();
  return typeof response === 'object' &&
    response !== null &&
    'devKey' in response
    ? response.devKey
    : undefined;
}

describe('translateElasticsearchError', () => {
  it.each<[string, Error, string, number]>([
    [
      'a timeout',
      new errors.TimeoutError('Request timed out'),
      'LOG_1006',
      504,
    ],
    [
      'a refused connection',
      new errors.ConnectionError('connect ECONNREFUSED 198.51.100.1:9200'),
      'LOG_1005',
      503,
    ],
    [
      'no living connection',
      new errors.NoLivingConnectionsError(
        'There are no living connections',
        diagnostic(503),
      ),
      'LOG_1005',
      503,
    ],
    [
      'an error answer',
      new errors.ResponseError(diagnostic(500)),
      'LOG_1002',
      502,
    ],
    [
      'a 4xx answer',
      new errors.ResponseError(diagnostic(400)),
      'LOG_1002',
      502,
    ],
    [
      'a body that is not JSON',
      new errors.DeserializationError('Unexpected token <', '<html>'),
      'LOG_1019',
      502,
    ],
    [
      'a server that is not Elasticsearch',
      new errors.ProductNotSupportedError('Elasticsearch'),
      'LOG_1019',
      502,
    ],
  ])('%s → %s', (_label, error, code, status) => {
    const refusal = translateElasticsearchError(error);

    expect(refusal).toBeInstanceOf(LogSearchException);
    expect(devKey(refusal)).toBe(code);
    expect(refusal?.getStatus()).toBe(status);
  });

  it('never carries the client error’s message, url or credentials to the caller', () => {
    const refusal = translateElasticsearchError(
      new errors.ConnectionError('connect ECONNREFUSED 198.51.100.1:9200'),
    );
    const json = JSON.stringify(refusal?.getResponse());

    expect(json).not.toContain('198.51.100.1');
    expect(json).not.toContain('ECONNREFUSED');
    expect(json).not.toContain('9200');
  });

  it.each([
    ['a programming error', new TypeError('x is undefined')],
    ['an aborted request', new errors.RequestAbortedError('aborted')],
    ['a configuration error', new errors.ConfigurationError('bad node')],
    ['a non-error', 'boom'],
  ])('leaves %s to the caller (null)', (_label, error) => {
    expect(translateElasticsearchError(error)).toBeNull();
  });
});

describe('describeElasticsearchError', () => {
  it('names the class and message', () => {
    expect(
      describeElasticsearchError(new errors.TimeoutError('Request timed out')),
    ).toBe('TimeoutError: Request timed out');
  });

  it('adds the status of an error answer and never the request headers', () => {
    const line = describeElasticsearchError(
      new errors.ResponseError(diagnostic(500)),
    );

    expect(line).toMatch(/^ResponseError: .*\(status 500\)$/);
    expect(line).not.toContain('c2VjcmV0OnBhc3M=');
  });

  it('describes a non-error by its string form', () => {
    expect(describeElasticsearchError('boom')).toBe('boom');
  });
});
