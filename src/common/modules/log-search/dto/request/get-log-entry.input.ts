import { Field, InputType } from '@nestjs/graphql';
import { IsStringFa } from '@nest-infra/exception';
import { MatchesFa } from '@nest-infra/exception';
import { LogSearchValidationErrorCode as Vld } from '../../enums/log-search-error-code.enum';

/**
 * An Elasticsearch document id as the log search returns it: 1–128 of letters, digits, `_`, `-`
 * (auto-generated ids are 20 base64url characters).
 */
export const LOG_DOCUMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Which record `gateway_logEntry` opens: the `id` of a `gateway_searchLogs` item.
 *
 * @example
 * // query { gateway_logEntry(input: { id: "pX3-PZIBm5d0kPqVQ1aZ" }) { traceId message requestBody } }
 */
@InputType('NestInfraLogEntryInput')
export class GetLogEntryInputDto {
  @Field(() => String, { description: 'شناسه لاگ' })
  @IsStringFa({ fieldName: 'شناسه لاگ', devKey: Vld.VLD_LOG_1054 })
  @MatchesFa({
    fieldName: 'شناسه لاگ',
    devKey: Vld.VLD_LOG_1055,
    pattern: LOG_DOCUMENT_ID_PATTERN,
  })
  id: string;
}
