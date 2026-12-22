import { ConfigService } from '@nestjs/config';
import {
  currentRequestContext,
  requestContext,
} from '../../../infrastructure/request-context';
import { ApiLogRecordFactory } from '../../log-shipper/application/api-log-record.factory';
import { LogShipper } from '../../log-shipper/application/log-shipper.service';
import type { ApiLogRecord } from '../../log-shipper/domain/api-log-record';
import { RequestLogger } from '../application/request-logger.service';
import { parseStructuredGraphqlQuery } from '../infrastructure/adapters/graphql/graphql-query.parser';
import { createRequestLogPlugin } from '../infrastructure/adapters/graphql/request-log.graphql-plugin';

describe('parseStructuredGraphqlQuery', () => {
  it('selects the matching operation when operationName is given in a multi-operation document', () => {
    const doc = `
      query FirstOp { firstField(a: 1) }
      mutation SecondOp { createOrder(amount: 42, flag: true, ratio: 1.5, tag: ACTIVE, note: null, list: [1, 2], meta: { k: "v" }, ref: $varId) { id status } }
    `;

    const parsed = parseStructuredGraphqlQuery(doc, 'SecondOp');
    expect(parsed).toEqual({
      query: 'mutation',
      selected: [{ createOrder: ['id', 'status'] }],
      input: {
        amount: 42,
        flag: true,
        ratio: 1.5,
        tag: 'ACTIVE',
        note: null,
        list: [1, 2],
        meta: { k: 'v' },
        ref: { variable: 'varId' },
      },
    });
  });

  it('defends against __proto__ prototype pollution in GraphQL object literals and arguments', () => {
    const doc = `query Q { item(input: { __proto__: { polluted: true }, ok: "yes" }) { id } }`;
    const parsed = parseStructuredGraphqlQuery(doc);

    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
    expect(parsed).not.toBeNull();
    const inputArg = parsed!.input.input as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(inputArg, '__proto__')).toBe(true);
    expect(inputArg.ok).toBe('yes');
  });

  it('returns null for empty, invalid, or fragment-only queries', () => {
    expect(parseStructuredGraphqlQuery(undefined)).toBeNull();
    expect(parseStructuredGraphqlQuery('')).toBeNull();
    expect(parseStructuredGraphqlQuery('query { broken(')).toBeNull();
    expect(parseStructuredGraphqlQuery('fragment F on User { id }')).toBeNull();
  });
});

describe('createRequestLogPlugin', () => {
  function makeRequestLogger(overrides: Record<string, unknown> = {}) {
    const shipped: ApiLogRecord[] = [];
    const config = new ConfigService({
      NEST_INFRA_LOG_SERVICE_NAME: 'api',
      ENV: 'test',
      NEST_INFRA_LOG_GRAPHQL: true,
      NEST_INFRA_LOG_REQUEST_BODY: true,
      NEST_INFRA_LOG_RESPONSE_BODY: true,
      ...overrides,
    });
    const factory = new ApiLogRecordFactory(config);
    const shipper = { ship: (r: ApiLogRecord) => shipped.push(r) } as unknown as LogShipper;
    return { requestLogger: new RequestLogger(shipper, factory, config), shipped };
  }

  it('does not elevate successful GraphQL responses with empty errors: [] to level error', async () => {
    const { requestLogger, shipped } = makeRequestLogger();
    const plugin = createRequestLogPlugin(requestLogger);

    const hooks = await plugin.requestDidStart!({
      request: { operationName: 'GetUser', query: 'query GetUser { user { id } }' },
    } as never);
    await hooks!.willSendResponse!({
      request: { operationName: 'GetUser', query: 'query GetUser { user { id } }' },
      response: { body: { singleResult: { data: { user: { id: '1' } }, errors: [] } }, http: { status: 200 } },
      contextValue: {},
    } as never);

    expect(shipped).toHaveLength(1);
    expect(shipped[0].level).toBe('info');
    expect(shipped[0].http.error).toBeNull();
  });

  it('joins GraphQL error messages and logs at level error', async () => {
    const { requestLogger, shipped } = makeRequestLogger();
    const plugin = createRequestLogPlugin(requestLogger);

    const hooks = await plugin.requestDidStart!({
      request: { operationName: 'FailOp', query: 'query FailOp { fail }' },
    } as never);
    await hooks!.willSendResponse!({
      request: { operationName: 'FailOp', query: 'query FailOp { fail }' },
      response: {
        body: { singleResult: { errors: [{ message: 'first err' }, { message: 'second err' }] } },
        http: { status: 200 },
      },
      contextValue: {},
    } as never);

    expect(shipped).toHaveLength(1);
    expect(shipped[0].level).toBe('error');
    expect(shipped[0].http.error).toBe('first err; second err');
  });

  it('skips IntrospectionQuery and marks requestContext as logged to prevent REST safety-net duplication', async () => {
    const { requestLogger, shipped } = makeRequestLogger();
    const plugin = createRequestLogPlugin(requestLogger);

    let loggedAfter = false;
    await requestContext.run(
      { correlationId: 'corr-intro', startedAt: Date.now(), req: {} },
      async () => {
        const hooks = await plugin.requestDidStart!({
          request: { operationName: 'IntrospectionQuery' },
        } as never);
        expect(hooks).toBeUndefined();
        loggedAfter = Boolean(currentRequestContext()?.logged);
      },
    );

    expect(loggedAfter).toBe(true);
    expect(shipped).toHaveLength(0);
  });
});
