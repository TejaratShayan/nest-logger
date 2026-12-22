import { estypes } from '@elastic/elasticsearch';
import { Injectable } from '@nestjs/common';
import {
  LOG_STRING_FIELDS,
  LogStringField,
} from './log-document.fields';

/** Mapping types an exact `term` / `prefix` / sort can run on. */
const KEYWORD_TYPES = new Set(['keyword', 'constant_keyword', 'wildcard']);

/** Mapping types a full-text `match` / `match_phrase` can run on. */
const TEXT_TYPES = new Set(['text', 'match_only_text']);

/** How long a resolved mapping is reused before `_field_caps` is asked again. */
export const LOG_FIELD_CAPS_TTL_MS = 5 * 60 * 1000;

/**
 * How one string field of the log document can be queried: the field an exact match uses
 * (`keyword`), the field a full-text match uses (`text`). Either is null when the mapping has no
 * such field.
 *
 * @example
 * // dynamic mapping (string → text + .keyword sub-field):
 * const traceId: ResolvedLogField = { keyword: 'traceId.keyword', text: 'traceId' };
 * // an index template that maps it as keyword:
 * const traceIdKeyword: ResolvedLogField = { keyword: 'traceId', text: null };
 */
export interface ResolvedLogField {
  keyword: string | null;
  text: string | null;
}

/** The resolution of every field in `LOG_STRING_FIELDS`. */
export type ResolvedLogFields = Record<LogStringField, ResolvedLogField>;

/** The `_field_caps` call the resolver needs; the Elasticsearch client satisfies it. */
export type FieldCapsReader = (
  request: estypes.FieldCapsRequest,
) => Promise<estypes.FieldCapsResponse>;

function typesOf(
  fields: estypes.FieldCapsResponse['fields'],
  name: string,
): string[] {
  const caps = fields[name];
  return caps ? Object.keys(caps) : [];
}

function allIn(types: string[], allowed: Set<string>): boolean {
  return types.length > 0 && types.every((type) => allowed.has(type));
}

function resolveOne(
  fields: estypes.FieldCapsResponse['fields'],
  path: string,
): ResolvedLogField {
  const own = typesOf(fields, path);
  const sub = typesOf(fields, `${path}.keyword`);
  return {
    keyword: allIn(own, KEYWORD_TYPES)
      ? path
      : allIn(sub, KEYWORD_TYPES)
        ? `${path}.keyword`
        : null,
    text: allIn(own, TEXT_TYPES) ? path : null,
  };
}

/**
 * Works out, from a `_field_caps` answer, which concrete field each log field is queried on.
 *
 * Fluent Bit leaves the mapping to Elasticsearch, and the deployment may or may not add an index
 * template, so the same value can sit in `traceId` (keyword), or in `traceId` (text) with the
 * exact value in `traceId.keyword`. A `term` on the text field would silently match nothing for a
 * hyphenated id, so the exact field is picked from the real mapping:
 *
 * - `keyword`: the field itself when every index maps it as a keyword type, else its `.keyword`
 *   sub-field when that is a keyword type, else null.
 * - `text`: the field itself when every index maps it as a text type, else null.
 *
 * @param fields - The `fields` of the `_field_caps` response.
 * @returns The resolution of every log string field.
 *
 * @example
 * resolveLogFields({
 *   traceId: { text: { type: 'text', searchable: true, aggregatable: false } },
 *   'traceId.keyword': { keyword: { type: 'keyword', searchable: true, aggregatable: true } },
 * }).traceId;
 * // { keyword: 'traceId.keyword', text: 'traceId' }
 */
export function resolveLogFields(
  fields: estypes.FieldCapsResponse['fields'],
): ResolvedLogFields {
  const f = LOG_STRING_FIELDS;
  return {
    traceId: resolveOne(fields, f.traceId),
    requestId: resolveOne(fields, f.requestId),
    correlationId: resolveOne(fields, f.correlationId),
    service: resolveOne(fields, f.service),
    environment: resolveOne(fields, f.environment),
    level: resolveOne(fields, f.level),
    kind: resolveOne(fields, f.kind),
    stream: resolveOne(fields, f.stream),
    method: resolveOne(fields, f.method),
    path: resolveOne(fields, f.path),
    operation: resolveOne(fields, f.operation),
    message: resolveOne(fields, f.message),
    coreApp: resolveOne(fields, f.coreApp),
    username: resolveOne(fields, f.username),
    productSlug: resolveOne(fields, f.productSlug),
    chainSlug: resolveOne(fields, f.chainSlug),
  };
}

/**
 * Every concrete field `_field_caps` is asked about: each log field and its `.keyword` sub-field.
 *
 * @example
 * logFieldCapsNames().slice(0, 2); // ['traceId', 'traceId.keyword']
 */
export function logFieldCapsNames(): string[] {
  return Object.values(LOG_STRING_FIELDS).flatMap((path) => [
    path,
    `${path}.keyword`,
  ]);
}

/**
 * Resolves, and caches for {@link LOG_FIELD_CAPS_TTL_MS}, which concrete field each log field is
 * queried on (see {@link resolveLogFields}).
 *
 * The cache is the mapping of the log indices, not request data: it is the same for every caller
 * and changes only when the index template does. Concurrent first calls share one `_field_caps`
 * request. An answer that knows none of the fields (no log index exists yet) is used but not
 * cached, so the first records to arrive are picked up on the next search. A failed call is not
 * cached either; its error goes to the caller unchanged.
 *
 * @example
 * const resolver = new LogFieldResolver();
 * const fields = await resolver.resolve({
 *   index: 'nest_infra_gateway-*',
 *   readFieldCaps: (request) => client.fieldCaps(request),
 * });
 * fields.traceId.keyword; // 'traceId.keyword'
 */
@Injectable()
export class LogFieldResolver {
  private readonly cached = new Map<
    string,
    { fields: ResolvedLogFields; expiresAt: number }
  >();
  private readonly inFlight = new Map<string, Promise<ResolvedLogFields>>();

  /**
   * @param args.index - The log index pattern.
   * @param args.readFieldCaps - Sends the `_field_caps` request.
   * @returns The resolved fields.
   * @throws Whatever `readFieldCaps` throws, unchanged.
   */
  async resolve(args: {
    index: string;
    readFieldCaps: FieldCapsReader;
  }): Promise<ResolvedLogFields> {
    const entry = this.cached.get(args.index);
    if (entry && entry.expiresAt > Date.now()) {
      return entry.fields;
    }
    let pending = this.inFlight.get(args.index);
    if (!pending) {
      pending = this.load(args).finally(() => {
        this.inFlight.delete(args.index);
      });
      this.inFlight.set(args.index, pending);
    }
    return pending;
  }

  private async load(args: {
    index: string;
    readFieldCaps: FieldCapsReader;
  }): Promise<ResolvedLogFields> {
    const response = await args.readFieldCaps({
      index: args.index,
      fields: logFieldCapsNames(),
      ignore_unavailable: true,
      allow_no_indices: true,
    });
    const fields = response.fields ?? {};
    const resolved = resolveLogFields(fields);

    if (Object.keys(fields).length > 0) {
      this.cached.set(args.index, {
        fields: resolved,
        expiresAt: Date.now() + LOG_FIELD_CAPS_TTL_MS,
      });
    }
    return resolved;
  }
}
