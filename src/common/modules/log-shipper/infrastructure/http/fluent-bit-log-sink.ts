import { Agent as HttpAgent } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';

import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ILogSink } from '../../application/ports/log-sink.port';
import { ApiLogRecord } from '../../domain/api-log-record';
import axios, { AxiosInstance } from 'axios';

/**
 * GATEWAY_FLUENT_API followed by GATEWAY_FLUENT_PREFIX (the Fluent Bit tag path), with exactly one
 * slash between them. An empty prefix leaves the url unchanged.
 */
export function joinFluentEndpoint(url: string, prefix: string): string {
  const base = url.trim();
  const path = prefix.trim().replace(/^\/+/, '');
  if (!path) {
    return base;
  }
  return `${base.replace(/\/+$/, '')}/${path}`;
}

@Injectable()
export class FluentBitLogSink implements ILogSink, OnApplicationShutdown {
  private readonly logger = new Logger(FluentBitLogSink.name);
  private readonly http: AxiosInstance;
  private readonly endpoint: string;
  private readonly httpAgent = new HttpAgent({keepAlive:true});
  private readonly httpsAgent = new HttpsAgent({keepAlive:true});

  constructor(private readonly config: ConfigService) {
    this.endpoint = joinFluentEndpoint(
      this.config.get<string>('GATEWAY_FLUENT_API', ''),
      this.config.get<string>('GATEWAY_FLUENT_PREFIX', ''),
    );
    this.http = axios.create({
      timeout: this.config.get<number>('GATEWAY_FLUENT_TIMEOUT_MS', 2000),
      headers: { 'Content-Type': 'application/json' },
      httpAgent: this.httpAgent,
      httpsAgent: this.httpsAgent,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 300,
    });
  }

  onApplicationShutdown(): void { this.httpAgent.destroy(); this.httpsAgent.destroy(); }

  async send(records: ApiLogRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }

    try {
      await this.http.post(this.endpoint, records);
    } catch (error) {
      // Never log the records themselves — masked or not, they are not for
      // the application log. Only enough to identify what failed.
      this.logger.warn(
        `Failed to ship ${records.length} api log(s) [${records[0].correlationId}]: ${
          (error as Error)?.message
        }`,
      );
      throw error;
    }
  }
}
