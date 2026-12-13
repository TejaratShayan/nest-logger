import type { SearchLogsInput } from '../../application/search-logs/search-logs.types';
import type { SearchLogsInputDto } from '../../dto/request/search-logs.input';
/** GraphQL sends an omitted and a `null` optional field alike; the search treats both as "not given". */
function given<T>(value: T | null | undefined): T | undefined {
  return value ?? undefined;
}

/**
 * Maps the GraphQL input to the use case's input: the filters (a `null` one left undefined, so it
 * adds no clause), and the raw window, page size and cursor.
 *
 * @example
 * toSearchLogsInput({ traceId: 'abc-1', level: null, limit: 20 });
 * // { filters: { traceId: 'abc-1', level: undefined, … }, from: undefined, to: undefined, limit: 20, cursor: undefined }
 */
export function toSearchLogsInput(
  input: SearchLogsInputDto | undefined,
): SearchLogsInput {
  const i: SearchLogsInputDto = input ?? {};
  const filters: SearchLogsInput['filters'] = {
    traceId: given(i.traceId),
    requestId: given(i.requestId),
    correlationId: given(i.correlationId),
    service: given(i.service),
    environment: given(i.environment),
    level: given(i.level),
    kind: given(i.kind),
    stream: given(i.stream),
    method: given(i.method),
    path: given(i.path),
    statusCode: given(i.statusCode),
    operation: given(i.operation),
    coreApp: given(i.coreApp),
    username: given(i.username),
    productSlug: given(i.productSlug),
    chainSlug: given(i.chainSlug),
    message: given(i.message),
    search: given(i.search),
  };
  return {
    filters,
    from: given(i.from),
    to: given(i.to),
    limit: given(i.limit),
    cursor: given(i.cursor),
  };
}
