import { ConfigService } from '@nestjs/config';
import {
  FluentBitLogSink,
  joinFluentEndpoint,
} from '../infrastructure/http/fluent-bit-log-sink';
import axios from 'axios';

describe('joinFluentEndpoint', () => {
  it.each([
    ['http://fluent:9880', '', 'http://fluent:9880'],
    ['http://fluent:9880', '   ', 'http://fluent:9880'],
    ['http://fluent:9880', 'gateway.api', 'http://fluent:9880/gateway.api'],
    ['http://fluent:9880/', 'gateway.api', 'http://fluent:9880/gateway.api'],
    ['http://fluent:9880', '/gateway.api', 'http://fluent:9880/gateway.api'],
    ['http://fluent:9880//', '//gateway/api', 'http://fluent:9880/gateway/api'],
  ])('%s + %p → %s', (url, prefix, expected) => {
    expect(joinFluentEndpoint(url, prefix)).toBe(expected);
  });
});

describe('FluentBitLogSink', () => {
  function sinkWith(values: Record<string, string | number>) {
    const post = vi.fn().mockResolvedValue({ status: 201 });
    vi.spyOn(axios, 'create').mockReturnValue({ post } as unknown as ReturnType<
      typeof axios.create
    >);
    const config = {
      get: (key: string, fallback: unknown) => values[key] ?? fallback,
    } as unknown as ConfigService;
    return { post, sink: new FluentBitLogSink(config) };
  }

  afterEach(() => vi.restoreAllMocks());

  it('posts to GATEWAY_FLUENT_API followed by GATEWAY_FLUENT_PREFIX', async () => {
    const { post, sink } = sinkWith({
      GATEWAY_FLUENT_API: 'http://fluent:9880',
      GATEWAY_FLUENT_PREFIX: 'gateway.api',
    });

    await sink.send([
      { correlationId: 'c-1' } as unknown as Parameters<typeof sink.send>[0][0],
    ]);

    expect(post).toHaveBeenCalledWith(
      'http://fluent:9880/gateway.api',
      expect.any(Array),
    );
  });

  it('posts to GATEWAY_FLUENT_API unchanged when no prefix is set', async () => {
    const { post, sink } = sinkWith({
      GATEWAY_FLUENT_API: 'http://fluent:9880',
    });

    await sink.send([
      { correlationId: 'c-1' } as unknown as Parameters<typeof sink.send>[0][0],
    ]);

    expect(post).toHaveBeenCalledWith('http://fluent:9880', expect.any(Array));
  });
});
