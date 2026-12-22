import { Client } from '@elastic/elasticsearch';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { buildLogIndexPattern } from './log-index-pattern';

/**
 * Retries of one request on a connection failure. One, so a single dropped keep-alive socket does
 * not fail a search, while a down cluster still fails within about twice the timeout.
 */
const MAX_RETRIES = 1;

/**
 * The Elasticsearch client the log search reads through, built once from the environment, plus
 * the index pattern and the timeout every request uses.
 *
 * The credentials (`GATEWAY_ELASTICSEARCH_USERNAME` / `_PASSWORD`) stay inside the client; nothing
 * here exposes them. When `GATEWAY_ELASTICSEARCH_URL` is empty, or `GATEWAY_FLUENT_PREFIX` cannot
 * name an index, there is no client: the app still boots (local dev, CI) and a search answers
 * `LOG_1004` (503). That is warned once at boot so a misconfigured deployment is visible.
 *
 * @example
 * const connection = new ElasticsearchLogConnection(configService);
 * connection.indexPattern; // 'nest_infra_gateway-*'
 * await connection.client?.search({ index: connection.indexPattern ?? '', size: 1 });
 */
@Injectable()
export class ElasticsearchLogConnection implements OnModuleDestroy {
  private readonly logger = new Logger(ElasticsearchLogConnection.name);

  /** Null when log search is not configured. */
  readonly client: Client | null;
  /** `<GATEWAY_FLUENT_PREFIX>-*`, or null when the prefix cannot name an index. */
  readonly indexPattern: string | null;
  /** `GATEWAY_ELASTICSEARCH_TIMEOUT_MS`: client request timeout and Elasticsearch's search timeout. */
  readonly timeoutMs: number;

  /**
   * @param config - Supplies the `GATEWAY_ELASTICSEARCH_*` keys and `GATEWAY_FLUENT_PREFIX`.
   */
  constructor(config: ConfigService) {
    const url = config.get<string>('GATEWAY_ELASTICSEARCH_URL', '').trim();
    const username = config.get<string>('GATEWAY_ELASTICSEARCH_USERNAME', '');
    const password = config.get<string>('GATEWAY_ELASTICSEARCH_PASSWORD', '');
    this.timeoutMs = config.get<number>(
      'GATEWAY_ELASTICSEARCH_TIMEOUT_MS',
      5000,
    );
    this.indexPattern = buildLogIndexPattern(
      config.get<string>('NEST_INFRA_LOG_SEARCH_PREFIX') ?? config.get<string>('GATEWAY_FLUENT_PREFIX', ''),
    );

    if (!url) {
      if (config.get<boolean>('NEST_INFRA_LOG_SEARCH_ENABLED') !== false) this.logger.warn(
        'GATEWAY_ELASTICSEARCH_URL is not set — log search answers LOG_1004',
      );
      this.client = null;
      return;
    }
    if (!this.indexPattern) {
      this.logger.warn(
        'GATEWAY_FLUENT_PREFIX cannot name an Elasticsearch index — log search answers LOG_1004',
      );
      this.client = null;
      return;
    }

    this.client = new Client({
      node: url,
      ...(username && { auth: { username, password } }),
      requestTimeout: this.timeoutMs,
      maxRetries: MAX_RETRIES,
      name: config.get<string>('NEST_INFRA_LOG_SERVICE_NAME', 'nest-infra') + '-log-search',
    });
  }

  /** Closes the client's sockets when the app shuts down. */
  async onModuleDestroy(): Promise<void> {
    await this.client?.close();
  }
}
