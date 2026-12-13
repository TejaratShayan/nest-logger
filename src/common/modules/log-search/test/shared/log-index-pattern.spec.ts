import { buildLogIndexPattern } from '../../infrastructure/elasticsearch/log-index-pattern';

describe('buildLogIndexPattern', () => {
  it.each([
    ['nest_infra_gateway', 'nest_infra_gateway-*'],
    ['/nest_infra_gateway', 'nest_infra_gateway-*'],
    ['nest_infra_gateway/', 'nest_infra_gateway-*'],
    ['  /nest_infra_gateway/  ', 'nest_infra_gateway-*'],
    ['gateway.api', 'gateway.api-*'],
    ['logs-2', 'logs-2-*'],
  ])('builds the daily-index pattern from %p', (prefix, pattern) => {
    expect(buildLogIndexPattern(prefix)).toBe(pattern);
  });

  it.each([
    ['', 'empty'],
    ['   ', 'blank'],
    ['/', 'only a slash'],
    ['NestInfra_Gateway', 'uppercase (Elasticsearch refuses it)'],
    ['nest-infra/gateway', 'a nested path'],
    ['logs*', 'a wildcard that would widen the pattern'],
    ['a,b', 'a list of indices'],
    ['-logs', 'a leading dash'],
    ['_logs', 'a leading underscore'],
    ['logs gateway', 'a space'],
  ])('refuses %p (%s)', (prefix) => {
    expect(buildLogIndexPattern(prefix)).toBeNull();
  });
});
