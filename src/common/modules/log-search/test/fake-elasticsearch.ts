import { createServer, IncomingHttpHeaders, Server } from 'node:http';
import { AddressInfo } from 'node:net';

import { estypes } from '@elastic/elasticsearch';
import { LOG_STRING_FIELDS } from '../infrastructure/elasticsearch/log-document.fields';

/** One request the fake received, with its JSON body parsed. */
export interface FakeElasticsearchRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: IncomingHttpHeaders;
  body: unknown;
}

/**
 * How the fake answers one request. `body` is sent as JSON; `raw` is sent as is (to fake a broken
 * or non-JSON answer); `delayMs` holds the answer back (to fake a slow cluster); `product: false`
 * leaves out the `x-elastic-product` header a real Elasticsearch always sends.
 */
export interface FakeElasticsearchReply {
  status?: number;
  body?: unknown;
  raw?: string;
  contentType?: string;
  delayMs?: number;
  product?: boolean;
}

/** A running fake. Swap `onSearch` / `onFieldCaps` per test. */
export interface FakeElasticsearch {
  url: string;
  requests: FakeElasticsearchRequest[];
  onSearch: (request: FakeElasticsearchRequest) => FakeElasticsearchReply;
  onFieldCaps: (request: FakeElasticsearchRequest) => FakeElasticsearchReply;
  stop(): Promise<void>;
}

/**
 * The `_field_caps` answer of Elasticsearch's default dynamic mapping, which is what Fluent Bit
 * gets without an index template: every string is `text` with a `.keyword` sub-field.
 *
 * @example
 * dynamicMappingFieldCaps().fields.traceId; // { text: { type: 'text', … } }
 */
export function dynamicMappingFieldCaps(): estypes.FieldCapsResponse {
  const fields: estypes.FieldCapsResponse['fields'] = {};
  for (const path of Object.values(LOG_STRING_FIELDS)) {
    fields[path] = {
      text: { type: 'text', searchable: true, aggregatable: false },
    };
    fields[`${path}.keyword`] = {
      keyword: { type: 'keyword', searchable: true, aggregatable: true },
    };
  }
  return { indices: ['nest_infra_gateway-2026.10.07'], fields };
}

/**
 * A search answer with the given hits, as Elasticsearch shapes it.
 *
 * @example
 * searchAnswer([{ _id: 'a', _source: { traceId: 'abc-1' }, sort: ['2026-10-07T10:00:00.000Z', 'abc-1'] }]);
 */
export function searchAnswer(
  hits: Array<Record<string, unknown>>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    took: 3,
    timed_out: false,
    _shards: { total: 1, successful: 1, skipped: 0, failed: 0 },
    hits: { max_score: null, hits },
    ...extra,
  };
}

function parseBody(raw: string): unknown {
  if (raw.length === 0) {
    return null;
  }
  try {
    return JSON.parse(raw);
  } catch {
    // Documented result: a body the fake cannot parse is recorded as its raw text.
    return raw;
  }
}

/**
 * Starts an HTTP server on 127.0.0.1 that answers like Elasticsearch: `/_search` and
 * `/_field_caps` go to the swappable handlers (default: an empty result and the dynamic mapping);
 * anything else is a 404. Every request is recorded.
 *
 * @returns The running fake; call `stop()` in `afterAll`.
 *
 * @example
 * const es = await startFakeElasticsearch();
 * es.onSearch = () => ({ body: searchAnswer([]) });
 * // point GATEWAY_ELASTICSEARCH_URL at es.url
 * await es.stop();
 */
export async function startFakeElasticsearch(): Promise<FakeElasticsearch> {
  const timers = new Set<NodeJS.Timeout>();
  const fake: FakeElasticsearch = {
    url: '',
    requests: [],
    onSearch: () => ({ body: searchAnswer([]) }),
    onFieldCaps: () => ({ body: dynamicMappingFieldCaps() }),
    stop: async () => undefined,
  };

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const request: FakeElasticsearchRequest = {
        method: req.method ?? 'GET',
        path: url.pathname,
        query: url.searchParams,
        headers: req.headers,
        body: parseBody(Buffer.concat(chunks).toString('utf8')),
      };
      fake.requests.push(request);

      const reply: FakeElasticsearchReply = url.pathname.endsWith('/_search')
        ? fake.onSearch(request)
        : url.pathname.endsWith('/_field_caps')
          ? fake.onFieldCaps(request)
          : { status: 404, body: { error: 'no handler' } };

      const send = (): void => {
        if (res.destroyed) {
          return;
        }
        const headers: Record<string, string> = {
          'content-type': reply.contentType ?? 'application/json',
        };
        if (reply.product !== false) {
          headers['x-elastic-product'] = 'Elasticsearch';
        }
        res.writeHead(reply.status ?? 200, headers);
        res.end(reply.raw ?? JSON.stringify(reply.body ?? {}));
      };

      if (reply.delayMs) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          send();
        }, reply.delayMs);
        timers.add(timer);
      } else {
        send();
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address: string | AddressInfo | null = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('the fake Elasticsearch did not get a TCP port');
  }
  fake.url = `http://127.0.0.1:${address.port}`;
  fake.stop = async () => {
    for (const timer of timers) {
      clearTimeout(timer);
    }
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return fake;
}
