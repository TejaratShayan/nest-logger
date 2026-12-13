import { estypes } from '@elastic/elasticsearch';
import {
  LOG_FIELD_CAPS_TTL_MS,
  logFieldCapsNames,
  LogFieldResolver,
  resolveLogFields,
} from '../../infrastructure/elasticsearch/log-field.resolver';
import { dynamicMappingFieldCaps } from '../fake-elasticsearch';

const keyword = { type: 'keyword', searchable: true, aggregatable: true };
const text = { type: 'text', searchable: true, aggregatable: false };

describe('resolveLogFields', () => {
  it('dynamic mapping: exact on .keyword, full text on the field', () => {
    const fields = resolveLogFields(dynamicMappingFieldCaps().fields);

    expect(fields.traceId).toEqual({
      keyword: 'traceId.keyword',
      text: 'traceId',
    });
    expect(fields.environment).toEqual({ keyword: 'env.keyword', text: 'env' });
    expect(fields.message).toEqual({
      keyword: 'http.error.keyword',
      text: 'http.error',
    });
  });

  it('keyword mapping: exact on the field itself, no full text', () => {
    expect(resolveLogFields({ traceId: { keyword } }).traceId).toEqual({
      keyword: 'traceId',
      text: null,
    });
  });

  it('constant_keyword and wildcard count as exact-matchable', () => {
    const fields = resolveLogFields({
      service: { constant_keyword: { ...keyword, type: 'constant_keyword' } },
      'http.url': { wildcard: { ...keyword, type: 'wildcard' } },
    });

    expect(fields.service.keyword).toBe('service');
    expect(fields.path.keyword).toBe('http.url');
  });

  it('match_only_text counts as full text', () => {
    expect(
      resolveLogFields({
        'http.error': { match_only_text: { ...text, type: 'match_only_text' } },
      }).message,
    ).toEqual({ keyword: null, text: 'http.error' });
  });

  it('text only: no exact field', () => {
    expect(resolveLogFields({ traceId: { text } }).traceId).toEqual({
      keyword: null,
      text: 'traceId',
    });
  });

  it('a field text in one index and keyword in another uses its .keyword sub-field', () => {
    expect(
      resolveLogFields({
        traceId: { text, keyword },
        'traceId.keyword': { keyword },
      }).traceId,
    ).toEqual({ keyword: 'traceId.keyword', text: null });
  });

  it('an unmapped field resolves to nothing', () => {
    expect(resolveLogFields({}).requestId).toEqual({
      keyword: null,
      text: null,
    });
  });

  it('asks _field_caps about every field and its .keyword sub-field', () => {
    const names = logFieldCapsNames();

    expect(names).toContain('traceId');
    expect(names).toContain('traceId.keyword');
    expect(names).toContain('http.error.keyword');
    expect(names).toHaveLength(32);
  });
});

describe('LogFieldResolver', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function reader(response: estypes.FieldCapsResponse): {
    calls: estypes.FieldCapsRequest[];
    read: (
      request: estypes.FieldCapsRequest,
    ) => Promise<estypes.FieldCapsResponse>;
  } {
    const calls: estypes.FieldCapsRequest[] = [];
    return {
      calls,
      read: async (request) => {
        calls.push(request);
        await Promise.resolve();
        return response;
      },
    };
  }

  it('asks the log index pattern, tolerating missing indices', async () => {
    const caps = reader(dynamicMappingFieldCaps());

    await new LogFieldResolver().resolve({
      index: 'nest_infra_gateway-*',
      readFieldCaps: caps.read,
    });

    expect(caps.calls).toEqual([
      {
        index: 'nest_infra_gateway-*',
        fields: logFieldCapsNames(),
        ignore_unavailable: true,
        allow_no_indices: true,
      },
    ]);
  });

  it('reuses a resolved mapping until the TTL ends', async () => {
    vi.useFakeTimers({ now: new Date('2026-10-07T12:00:00.000Z') });
    const caps = reader(dynamicMappingFieldCaps());
    const resolver = new LogFieldResolver();
    const args = { index: 'nest_infra_gateway-*', readFieldCaps: caps.read };

    await resolver.resolve(args);
    await resolver.resolve(args);
    expect(caps.calls).toHaveLength(1);

    vi.setSystemTime(Date.now() + LOG_FIELD_CAPS_TTL_MS + 1);
    await resolver.resolve(args);
    expect(caps.calls).toHaveLength(2);
  });

  it('does not cache an answer that knows no field (no log index yet)', async () => {
    const caps = reader({ indices: [], fields: {} });
    const resolver = new LogFieldResolver();
    const args = { index: 'nest_infra_gateway-*', readFieldCaps: caps.read };

    const first = await resolver.resolve(args);
    await resolver.resolve(args);

    expect(first.traceId).toEqual({ keyword: null, text: null });
    expect(caps.calls).toHaveLength(2);
  });

  it('shares one _field_caps call between concurrent first searches', async () => {
    const caps = reader(dynamicMappingFieldCaps());
    const resolver = new LogFieldResolver();
    const args = { index: 'nest_infra_gateway-*', readFieldCaps: caps.read };

    const results = await Promise.all(
      Array.from({ length: 5 }, () => resolver.resolve(args)),
    );

    expect(caps.calls).toHaveLength(1);
    expect(new Set(results).size).toBe(1);
  });

  it('passes a failure through unchanged and does not cache it', async () => {
    const failure = new Error('field caps down');
    let fail = true;
    const resolver = new LogFieldResolver();
    const args = {
      index: 'nest_infra_gateway-*',
      readFieldCaps: async (): Promise<estypes.FieldCapsResponse> => {
        await Promise.resolve();
        if (fail) throw failure;
        return dynamicMappingFieldCaps();
      },
    };

    await expect(resolver.resolve(args)).rejects.toBe(failure);
    fail = false;
    await expect(resolver.resolve(args)).resolves.toHaveProperty('traceId');
  });

  it('treats an answer without fields like an empty mapping', async () => {
    const resolver = new LogFieldResolver();
    const fields = await resolver.resolve({
      index: 'nest_infra_gateway-*',
      readFieldCaps: async () => {
        await Promise.resolve();
        return JSON.parse('{"indices":[]}');
      },
    });

    expect(fields.traceId).toEqual({ keyword: null, text: null });
  });
});
