/**
 * Field rules of the log-search GraphQL inputs, run the way `ValidateGraphqlInput` runs them
 * (`plainToInstance` + `validate` with `whitelist`).
 *
 * What it proves: a valid input passes with every field kept, every field may be left out, and
 * each rule rejects its bad value with its own `VLD_LOG_*` devKey. A field that lost its only
 * validator would be stripped by the whitelist, and its "keeps every field" test would fail.
 *
 * @example
 * npx vitest run --project unit src/common/modules/log-search/test/dto/log-search.inputs.spec.ts
 */
import { GetLogEntryInputDto } from '../../dto/request/get-log-entry.input';
import { SearchLogsInputDto } from '../../dto/request/search-logs.input';
import { LogSearchValidationErrorCode as V } from '../../enums/log-search-error-code.enum';
import { validateInput } from '../../../../test/dto-validation.helper';

type Case = [field: string, value: unknown, devKey: string];

const VALID_SEARCH = {
  traceId: '8f3a7c1e-5b9d-4c2a-9e61-0d4f2b7a1c33',
  requestId: 'req.456:a_b',
  correlationId: 'corr-1',
  service: 'example-product',
  environment: 'production',
  level: 'error',
  kind: 'REST',
  stream: 'inbound',
  method: 'POST',
  path: '/api/payment',
  statusCode: 500,
  operation: 'gateway_searchLogs',
  coreApp: 'payment',
  username: 'example-user',
  productSlug: 'example-product',
  chainSlug: 'main',
  message: 'connection failed',
  search: 'RabbitMQ',
  from: '2026-10-07T00:00:00Z',
  to: '2026-10-07T23:59:59Z',
  limit: 50,
  cursor: 'eyJ2IjoxLCJzIjpbXX0',
};

const SEARCH_CASES: Case[] = [
  ['traceId', 42, V.VLD_LOG_1001],
  ['traceId', 'a'.repeat(129), V.VLD_LOG_1002],
  ['traceId', '', V.VLD_LOG_1003],
  ['traceId', 'abc 123', V.VLD_LOG_1003],
  ['traceId', '*', V.VLD_LOG_1003],
  ['traceId', '-abc', V.VLD_LOG_1003],
  ['requestId', 42, V.VLD_LOG_1004],
  ['requestId', 'a'.repeat(129), V.VLD_LOG_1005],
  ['requestId', 'req"1', V.VLD_LOG_1006],
  ['correlationId', true, V.VLD_LOG_1007],
  ['correlationId', 'a'.repeat(129), V.VLD_LOG_1008],
  ['correlationId', 'a/b', V.VLD_LOG_1009],
  ['service', 1, V.VLD_LOG_1010],
  ['service', 'a'.repeat(65), V.VLD_LOG_1011],
  ['service', 'pay ment', V.VLD_LOG_1012],
  ['environment', 1, V.VLD_LOG_1013],
  ['environment', 'a'.repeat(65), V.VLD_LOG_1014],
  ['environment', '', V.VLD_LOG_1015],
  ['level', 'ERROR', V.VLD_LOG_1016],
  ['level', 'fatal', V.VLD_LOG_1016],
  ['kind', 'SOAP', V.VLD_LOG_1017],
  ['stream', 'sideways', V.VLD_LOG_1018],
  ['method', 'TRACE', V.VLD_LOG_1019],
  ['path', 7, V.VLD_LOG_1020],
  ['path', '', V.VLD_LOG_1021],
  ['path', `/${'a'.repeat(512)}`, V.VLD_LOG_1022],
  ['statusCode', 'abc', V.VLD_LOG_1023],
  ['statusCode', 500.5, V.VLD_LOG_1023],
  ['statusCode', 99, V.VLD_LOG_1024],
  ['statusCode', 600, V.VLD_LOG_1025],
  ['operation', 1, V.VLD_LOG_1026],
  ['operation', '', V.VLD_LOG_1027],
  ['operation', 'a'.repeat(129), V.VLD_LOG_1028],
  ['coreApp', 1, V.VLD_LOG_1029],
  ['coreApp', 'a'.repeat(65), V.VLD_LOG_1030],
  ['coreApp', 'pay*', V.VLD_LOG_1031],
  ['username', 1, V.VLD_LOG_1032],
  ['username', '', V.VLD_LOG_1033],
  ['username', 'a'.repeat(129), V.VLD_LOG_1034],
  ['productSlug', 1, V.VLD_LOG_1035],
  ['productSlug', 'a'.repeat(65), V.VLD_LOG_1036],
  ['productSlug', 'invalid slug', V.VLD_LOG_1037],
  ['chainSlug', 1, V.VLD_LOG_1038],
  ['chainSlug', 'a'.repeat(65), V.VLD_LOG_1039],
  ['chainSlug', 'main/x', V.VLD_LOG_1040],
  ['message', 1, V.VLD_LOG_1041],
  ['message', '', V.VLD_LOG_1042],
  ['message', '   ', V.VLD_LOG_1042],
  ['message', 'a'.repeat(201), V.VLD_LOG_1043],
  ['search', 1, V.VLD_LOG_1044],
  ['search', '', V.VLD_LOG_1045],
  ['search', '\t \n', V.VLD_LOG_1045],
  ['search', 'a'.repeat(201), V.VLD_LOG_1046],
  ['from', 'yesterday', V.VLD_LOG_1047],
  ['from', '2026-13-01', V.VLD_LOG_1047],
  ['to', 'now', V.VLD_LOG_1048],
  ['to', 1791369131123, V.VLD_LOG_1048],
  ['limit', 'ten', V.VLD_LOG_1049],
  ['limit', 2.5, V.VLD_LOG_1049],
  ['limit', 0, V.VLD_LOG_1050],
  ['limit', -1, V.VLD_LOG_1050],
  ['cursor', 1, V.VLD_LOG_1051],
  ['cursor', '', V.VLD_LOG_1052],
  ['cursor', 'a'.repeat(513), V.VLD_LOG_1053],
];

describe('SearchLogsInputDto', () => {
  it('accepts a valid input and keeps every field', async () => {
    const { devKeys, instance } = await validateInput(
      SearchLogsInputDto,
      VALID_SEARCH,
    );

    expect(devKeys).toEqual([]);
    expect(instance).toEqual(VALID_SEARCH);
  });

  it('accepts an empty input: every filter is optional', async () => {
    expect((await validateInput(SearchLogsInputDto, {})).devKeys).toEqual([]);
  });

  it('accepts null for every field (GraphQL "not given")', async () => {
    const nulls = Object.fromEntries(
      Object.keys(VALID_SEARCH).map((key) => [key, null]),
    );

    expect((await validateInput(SearchLogsInputDto, nulls)).devKeys).toEqual(
      [],
    );
  });

  it.each([
    ['traceId', { traceId: 'abc123' }],
    ['statusCode', { statusCode: 500 }],
    ['search', { search: 'connection failed' }],
  ])('accepts a single %s filter', async (_name, input) => {
    expect((await validateInput(SearchLogsInputDto, input)).devKeys).toEqual(
      [],
    );
  });

  it.each(SEARCH_CASES)(
    'rejects %s = %j with %s',
    async (field, value, devKey) => {
      const { devKeys } = await validateInput(SearchLogsInputDto, {
        ...VALID_SEARCH,
        [field]: value,
      });

      expect(devKeys).toContain(devKey);
    },
  );

  it('drops a field it does not know', async () => {
    const { instance } = await validateInput(SearchLogsInputDto, {
      traceId: 'abc',
      index: 'other-index-*',
    });

    expect(instance).not.toHaveProperty('index');
  });
});

describe('GetLogEntryInputDto', () => {
  it('accepts an Elasticsearch document id', async () => {
    const { devKeys, instance } = await validateInput(GetLogEntryInputDto, {
      id: 'pX3-PZIBm5d0kPqVQ1aZ',
    });

    expect(devKeys).toEqual([]);
    expect(instance).toEqual({ id: 'pX3-PZIBm5d0kPqVQ1aZ' });
  });

  it.each<Case>([
    ['id', 12, V.VLD_LOG_1054],
    ['id', '', V.VLD_LOG_1055],
    ['id', 'a'.repeat(129), V.VLD_LOG_1055],
    ['id', '../other-index/_doc/1', V.VLD_LOG_1055],
    ['id', 'abc def', V.VLD_LOG_1055],
  ])('rejects %s = %j with %s', async (field, value, devKey) => {
    const { devKeys } = await validateInput(GetLogEntryInputDto, {
      [field]: value,
    });

    expect(devKeys).toContain(devKey);
  });
});
