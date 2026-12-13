import { Client } from '@elastic/elasticsearch';
import { Logger } from '@nestjs/common';
import { ElasticsearchLogConnection } from '../../infrastructure/elasticsearch/elasticsearch-log-connection';
import { makeConfig } from '../helpers';

describe('ElasticsearchLogConnection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a client, the index pattern and the timeout from the environment', async () => {
    const connection = new ElasticsearchLogConnection(
      makeConfig({
        GATEWAY_ELASTICSEARCH_URL: 'http://127.0.0.1:9200',
        GATEWAY_ELASTICSEARCH_USERNAME: 'reader',
        GATEWAY_ELASTICSEARCH_PASSWORD: 'secret',
        GATEWAY_ELASTICSEARCH_TIMEOUT_MS: 1500,
      }),
    );

    expect(connection.client).toBeInstanceOf(Client);
    expect(connection.indexPattern).toBe('nest_infra_gateway-*');
    expect(connection.timeoutMs).toBe(1500);
    await connection.onModuleDestroy();
  });

  it('keeps the credentials inside the client', async () => {
    const connection = new ElasticsearchLogConnection(
      makeConfig({
        GATEWAY_ELASTICSEARCH_URL: 'http://127.0.0.1:9200',
        GATEWAY_ELASTICSEARCH_USERNAME: 'reader',
        GATEWAY_ELASTICSEARCH_PASSWORD: 'secret',
      }),
    );

    expect(Object.keys(connection)).not.toContain('password');
    expect(JSON.stringify({ ...connection, client: undefined })).not.toContain(
      'secret',
    );
    await connection.onModuleDestroy();
  });

  it('has no client and warns once when GATEWAY_ELASTICSEARCH_URL is empty', async () => {
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    const connection = new ElasticsearchLogConnection(
      makeConfig({ GATEWAY_ELASTICSEARCH_URL: '' }),
    );

    expect(connection.client).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('GATEWAY_ELASTICSEARCH_URL');
    await expect(connection.onModuleDestroy()).resolves.toBeUndefined();
  });

  it('has no client when GATEWAY_FLUENT_PREFIX cannot name an index', () => {
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    const connection = new ElasticsearchLogConnection(
      makeConfig({
        GATEWAY_ELASTICSEARCH_URL: 'http://127.0.0.1:9200',
        GATEWAY_FLUENT_PREFIX: 'logs/*',
      }),
    );

    expect(connection.client).toBeNull();
    expect(connection.indexPattern).toBeNull();
    expect(warn.mock.calls[0][0]).toContain('GATEWAY_FLUENT_PREFIX');
  });

  it('closes the client on shutdown', async () => {
    const connection = new ElasticsearchLogConnection(
      makeConfig({ GATEWAY_ELASTICSEARCH_URL: 'http://127.0.0.1:9200' }),
    );
    const close = vi.spyOn(Client.prototype, 'close');

    await connection.onModuleDestroy();

    expect(close).toHaveBeenCalledTimes(1);
  });
});
