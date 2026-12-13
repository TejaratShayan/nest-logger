import { Field, InputType, Int, registerEnumType } from '@nestjs/graphql';
import { IsDateStringFa } from '@nest-infra/exception';
import { IsEnumFa } from '@nest-infra/exception';
import { IsIntFa } from '@nest-infra/exception';
import { IsNotEmptyFa } from '@nest-infra/exception';
import { IsStringFa } from '@nest-infra/exception';
import { MatchesFa } from '@nest-infra/exception';
import { MaxFa } from '@nest-infra/exception';
import { MaxLengthFa } from '@nest-infra/exception';
import { MinFa } from '@nest-infra/exception';
import {
  LogHttpMethodFilter,
  LogKindFilter,
  LogLevelFilter,
  LogStreamFilter,
} from '../../domain/log-search-criteria';
import { LogSearchValidationErrorCode as Vld } from '../../enums/log-search-error-code.enum';
import { IsOptional } from 'class-validator';

registerEnumType(LogLevelFilter, { name: 'NestInfraLogLevel' });
registerEnumType(LogKindFilter, { name: 'NestInfraLogKind' });
registerEnumType(LogStreamFilter, { name: 'NestInfraLogStream' });
registerEnumType(LogHttpMethodFilter, { name: 'NestInfraLogHttpMethod' });

/**
 * A request id as gateway issues it (a uuid) or a caller sends it in `x-request-id`: letters,
 * digits, `.`, `_`, `:`, `-`, starting with a letter or a digit.
 */
export const LOG_ID_VALUE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/** A service, environment, core app or slug name. */
export const LOG_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** Text with at least one non-space character. */
export const NOT_BLANK_PATTERN = /\S/;

/** Longest accepted identifier filter. */
export const MAX_LOG_ID_LENGTH = 128;

/** Longest accepted name filter. */
export const MAX_LOG_NAME_LENGTH = 64;

/** Longest accepted free text (`message`, `search`). */
export const MAX_LOG_TEXT_LENGTH = 200;

/** Longest accepted `path`. */
export const MAX_LOG_PATH_LENGTH = 512;

/** Longest accepted cursor; the API's own cursors are well under it. */
export const MAX_LOG_CURSOR_LENGTH = 512;

/**
 * The filters of `gateway_searchLogs`. Every field is optional and the given ones must all match
 * (AND). Every rule has its own `VLD_LOG_*` code. The time window, the page size against
 * `GATEWAY_ELASTICSEARCH_MAX_RESULTS` and the cursor's content are checked by the workflow
 * (`LOG_1008`–`LOG_1013`), since they depend on configuration and on each other.
 *
 * @example
 * // query {
 * //   gateway_searchLogs(input: { service: "gateway", level: ERROR, statusCode: 500, search: "RabbitMQ",
 * //                              from: "2026-10-07T00:00:00Z", to: "2026-10-07T23:59:59Z" }) {
 * //     items { id timestamp level message traceId path statusCode }
 * //     pagination { hasMore nextCursor }
 * //   }
 * // }
 */
@InputType('gateway_SearchLogsInput')
export class SearchLogsInputDto {
  /** The id a caller got back in an error body (`traceId`) or the `x-trace-id` header. */
  @Field(() => String, { description: 'شناسه ردیابی', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'شناسه ردیابی', devKey: Vld.VLD_LOG_1001 })
  @MaxLengthFa({
    fieldName: 'شناسه ردیابی',
    devKey: Vld.VLD_LOG_1002,
    max: MAX_LOG_ID_LENGTH,
  })
  @MatchesFa({
    fieldName: 'شناسه ردیابی',
    devKey: Vld.VLD_LOG_1003,
    pattern: LOG_ID_VALUE_PATTERN,
  })
  traceId?: string | null;

  @Field(() => String, { description: 'شناسه درخواست', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'شناسه درخواست', devKey: Vld.VLD_LOG_1004 })
  @MaxLengthFa({
    fieldName: 'شناسه درخواست',
    devKey: Vld.VLD_LOG_1005,
    max: MAX_LOG_ID_LENGTH,
  })
  @MatchesFa({
    fieldName: 'شناسه درخواست',
    devKey: Vld.VLD_LOG_1006,
    pattern: LOG_ID_VALUE_PATTERN,
  })
  requestId?: string | null;

  @Field(() => String, { description: 'شناسه همبستگی', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'شناسه همبستگی', devKey: Vld.VLD_LOG_1007 })
  @MaxLengthFa({
    fieldName: 'شناسه همبستگی',
    devKey: Vld.VLD_LOG_1008,
    max: MAX_LOG_ID_LENGTH,
  })
  @MatchesFa({
    fieldName: 'شناسه همبستگی',
    devKey: Vld.VLD_LOG_1009,
    pattern: LOG_ID_VALUE_PATTERN,
  })
  correlationId?: string | null;

  /** The service name in the record (`gateway` for every record gateway ships). */
  @Field(() => String, { description: 'نام سرویس', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نام سرویس', devKey: Vld.VLD_LOG_1010 })
  @MaxLengthFa({
    fieldName: 'نام سرویس',
    devKey: Vld.VLD_LOG_1011,
    max: MAX_LOG_NAME_LENGTH,
  })
  @MatchesFa({
    fieldName: 'نام سرویس',
    devKey: Vld.VLD_LOG_1012,
    pattern: LOG_NAME_PATTERN,
  })
  service?: string | null;

  /** The deployment name (`ENV`, else `NODE_ENV`), e.g. `production`. */
  @Field(() => String, { description: 'نام محیط', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نام محیط', devKey: Vld.VLD_LOG_1013 })
  @MaxLengthFa({
    fieldName: 'نام محیط',
    devKey: Vld.VLD_LOG_1014,
    max: MAX_LOG_NAME_LENGTH,
  })
  @MatchesFa({
    fieldName: 'نام محیط',
    devKey: Vld.VLD_LOG_1015,
    pattern: LOG_NAME_PATTERN,
  })
  environment?: string | null;

  @Field(() => LogLevelFilter, { description: 'سطح لاگ', nullable: true })
  @IsOptional()
  @IsEnumFa({
    fieldName: 'سطح لاگ',
    devKey: Vld.VLD_LOG_1016,
    enumObj: LogLevelFilter,
  })
  level?: LogLevelFilter | null;

  @Field(() => LogKindFilter, { description: 'نوع لاگ', nullable: true })
  @IsOptional()
  @IsEnumFa({
    fieldName: 'نوع لاگ',
    devKey: Vld.VLD_LOG_1017,
    enumObj: LogKindFilter,
  })
  kind?: LogKindFilter | null;

  @Field(() => LogStreamFilter, { description: 'جهت لاگ', nullable: true })
  @IsOptional()
  @IsEnumFa({
    fieldName: 'جهت لاگ',
    devKey: Vld.VLD_LOG_1018,
    enumObj: LogStreamFilter,
  })
  stream?: LogStreamFilter | null;

  @Field(() => LogHttpMethodFilter, { description: 'متد HTTP', nullable: true })
  @IsOptional()
  @IsEnumFa({
    fieldName: 'متد HTTP',
    devKey: Vld.VLD_LOG_1019,
    enumObj: LogHttpMethodFilter,
  })
  method?: LogHttpMethodFilter | null;

  /** Words of a path, in order, anywhere in the url (e.g. `/api/payment`). */
  @Field(() => String, { description: 'مسیر', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'مسیر', devKey: Vld.VLD_LOG_1020 })
  @IsNotEmptyFa({ fieldName: 'مسیر', devKey: Vld.VLD_LOG_1021 })
  @MaxLengthFa({
    fieldName: 'مسیر',
    devKey: Vld.VLD_LOG_1022,
    max: MAX_LOG_PATH_LENGTH,
  })
  path?: string | null;

  @Field(() => Int, { description: 'کد وضعیت', nullable: true })
  @IsOptional()
  @IsIntFa({ fieldName: 'کد وضعیت', devKey: Vld.VLD_LOG_1023 })
  @MinFa({ fieldName: 'کد وضعیت', devKey: Vld.VLD_LOG_1024, minValue: 100 })
  @MaxFa({ fieldName: 'کد وضعیت', devKey: Vld.VLD_LOG_1025, maxValue: 599 })
  statusCode?: number | null;

  /**
   * The route pattern (REST, e.g. `/v1/:productSlug/:chainSlug/payment`), the `operationName` the
   * GraphQL client sent (e.g. `SearchLogs`, not the field `gateway_searchLogs`), or the core
   * operation of an outbound call.
   */
  @Field(() => String, { description: 'نام عملیات', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نام عملیات', devKey: Vld.VLD_LOG_1026 })
  @IsNotEmptyFa({ fieldName: 'نام عملیات', devKey: Vld.VLD_LOG_1027 })
  @MaxLengthFa({
    fieldName: 'نام عملیات',
    devKey: Vld.VLD_LOG_1028,
    max: MAX_LOG_ID_LENGTH,
  })
  operation?: string | null;

  /** The core application of an outbound call, e.g. `payment`. */
  @Field(() => String, { description: 'نام اپلیکیشن کور', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نام اپلیکیشن کور', devKey: Vld.VLD_LOG_1029 })
  @MaxLengthFa({
    fieldName: 'نام اپلیکیشن کور',
    devKey: Vld.VLD_LOG_1030,
    max: MAX_LOG_NAME_LENGTH,
  })
  @MatchesFa({
    fieldName: 'نام اپلیکیشن کور',
    devKey: Vld.VLD_LOG_1031,
    pattern: LOG_NAME_PATTERN,
  })
  coreApp?: string | null;

  /** The token's `preferred_username`. */
  @Field(() => String, { description: 'نام کاربری', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نام کاربری', devKey: Vld.VLD_LOG_1032 })
  @IsNotEmptyFa({ fieldName: 'نام کاربری', devKey: Vld.VLD_LOG_1033 })
  @MaxLengthFa({
    fieldName: 'نام کاربری',
    devKey: Vld.VLD_LOG_1034,
    max: MAX_LOG_ID_LENGTH,
  })
  username?: string | null;

  @Field(() => String, { description: 'نام ویژه محصول', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نام ویژه محصول', devKey: Vld.VLD_LOG_1035 })
  @MaxLengthFa({
    fieldName: 'نام ویژه محصول',
    devKey: Vld.VLD_LOG_1036,
    max: MAX_LOG_NAME_LENGTH,
  })
  @MatchesFa({
    fieldName: 'نام ویژه محصول',
    devKey: Vld.VLD_LOG_1037,
    pattern: LOG_NAME_PATTERN,
  })
  productSlug?: string | null;

  @Field(() => String, { description: 'نام ویژه زنجیره محصول', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نام ویژه لاین محصول', devKey: Vld.VLD_LOG_1038 })
  @MaxLengthFa({
    fieldName: 'نام ویژه لاین محصول',
    devKey: Vld.VLD_LOG_1039,
    max: MAX_LOG_NAME_LENGTH,
  })
  @MatchesFa({
    fieldName: 'نام ویژه لاین محصول',
    devKey: Vld.VLD_LOG_1040,
    pattern: LOG_NAME_PATTERN,
  })
  chainSlug?: string | null;

  /** Every word in the record's error message. */
  @Field(() => String, { description: 'متن خطا', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'متن خطا', devKey: Vld.VLD_LOG_1041 })
  @MatchesFa({
    fieldName: 'متن خطا',
    devKey: Vld.VLD_LOG_1042,
    pattern: NOT_BLANK_PATTERN,
  })
  @MaxLengthFa({
    fieldName: 'متن خطا',
    devKey: Vld.VLD_LOG_1043,
    max: MAX_LOG_TEXT_LENGTH,
  })
  message?: string | null;

  /** Every word in one of: the error message, the url, the operation name. */
  @Field(() => String, { description: 'عبارت جستجو', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'عبارت جستجو', devKey: Vld.VLD_LOG_1044 })
  @MatchesFa({
    fieldName: 'عبارت جستجو',
    devKey: Vld.VLD_LOG_1045,
    pattern: NOT_BLANK_PATTERN,
  })
  @MaxLengthFa({
    fieldName: 'عبارت جستجو',
    devKey: Vld.VLD_LOG_1046,
    max: MAX_LOG_TEXT_LENGTH,
  })
  search?: string | null;

  /** ISO 8601. Defaults to `to` minus one day (minus the whole allowed window for an id search). */
  @Field(() => String, { description: 'تاریخ شروع', nullable: true })
  @IsOptional()
  @IsDateStringFa({ fieldName: 'تاریخ شروع', devKey: Vld.VLD_LOG_1047 })
  from?: string | null;

  /** ISO 8601. Defaults to now. */
  @Field(() => String, { description: 'تاریخ پایان', nullable: true })
  @IsOptional()
  @IsDateStringFa({ fieldName: 'تاریخ پایان', devKey: Vld.VLD_LOG_1048 })
  to?: string | null;

  /** Page size. Defaults to, and may not exceed, `GATEWAY_ELASTICSEARCH_MAX_RESULTS`. */
  @Field(() => Int, { description: 'تعداد نتایج', nullable: true })
  @IsOptional()
  @IsIntFa({ fieldName: 'تعداد نتایج', devKey: Vld.VLD_LOG_1049 })
  @MinFa({ fieldName: 'تعداد نتایج', devKey: Vld.VLD_LOG_1050, minValue: 1 })
  limit?: number | null;

  /** The `pagination.nextCursor` of the previous page. */
  @Field(() => String, { description: 'نشانگر صفحه', nullable: true })
  @IsOptional()
  @IsStringFa({ fieldName: 'نشانگر صفحه', devKey: Vld.VLD_LOG_1051 })
  @IsNotEmptyFa({ fieldName: 'نشانگر صفحه', devKey: Vld.VLD_LOG_1052 })
  @MaxLengthFa({
    fieldName: 'نشانگر صفحه',
    devKey: Vld.VLD_LOG_1053,
    max: MAX_LOG_CURSOR_LENGTH,
  })
  cursor?: string | null;
}
