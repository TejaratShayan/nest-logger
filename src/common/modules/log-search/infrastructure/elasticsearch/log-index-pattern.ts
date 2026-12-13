/**
 * What Elasticsearch accepts as the start of an index name: lowercase, starting with a letter or a
 * digit, then letters, digits, `_`, `-`, `.`. Everything else (`/`, `*`, `,`, spaces, uppercase)
 * would either be refused by Elasticsearch or widen the pattern to other indices.
 */
const INDEX_PREFIX = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * Builds the index pattern the api logs are searched in from `GATEWAY_FLUENT_PREFIX`.
 *
 * `GATEWAY_FLUENT_PREFIX` is the path `FluentBitLogSink` posts to, which Fluent Bit's HTTP input
 * turns into the record's tag. The Elasticsearch output writes daily indices named after it
 * (`Logstash_Format On`, `<prefix>-YYYY.MM.DD`), so `<prefix>-*` covers every day. Slashes around
 * the value are dropped, as `joinFluentEndpoint` drops them.
 *
 * @param fluentPrefix - The raw `GATEWAY_FLUENT_PREFIX` value.
 * @returns The pattern, or null when the prefix is empty or cannot name an index; log search is
 *   then reported as not configured rather than searching a wrong or overly wide pattern.
 *
 * @example
 * buildLogIndexPattern('nest_infra_gateway');   // 'nest_infra_gateway-*'
 * buildLogIndexPattern('/nest_infra_gateway/'); // 'nest_infra_gateway-*'
 * buildLogIndexPattern('');              // null
 * buildLogIndexPattern('logs/*');        // null
 */
export function buildLogIndexPattern(fluentPrefix: string): string | null {
  const prefix = fluentPrefix.trim().replace(/^\/+|\/+$/g, '');
  if (!INDEX_PREFIX.test(prefix)) {
    return null;
  }
  return `${prefix}-*`;
}
