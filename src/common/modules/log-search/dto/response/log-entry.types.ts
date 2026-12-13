import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import GraphQLJSON from 'graphql-type-json';

/**
 * The GraphQL answers of the log panel (`gateway_searchLogs`, `gateway_logEntry`). The values are
 * the ones stored in the log record; a field the record lacks is null. Enumerated values (`level`,
 * `kind`, `stream`) are plain strings here, so a record written by an older build with another
 * value still renders instead of failing the whole page.
 */

/**
 * One search result.
 *
 * @example
 * // { id: 'pX3-PZIBm5d0kPqVQ1aZ', timestamp: '2026-10-07T10:32:11.123Z', level: 'error', service: 'gateway',
 * //   traceId: '8f3a7c1e-…', method: 'POST', path: '/v1/example-product/main/items', statusCode: 500,
 * //   message: 'RabbitMQ connection failed', … }
 */
@ObjectType('NestInfraLogEntrySummary')
export class LogEntrySummaryType {
  /** Pass to `gateway_logEntry` to open the record. */
  @Field(() => ID, { description: 'شناسه لاگ' })
  id: string;

  /** When gateway produced the record. */
  @Field(() => String, { description: 'زمان ثبت', nullable: true })
  timestamp: string | null;

  /** When Fluent Bit received it; results are ordered by it, newest first. */
  @Field(() => String, {
    description: 'زمان ثبت در سامانه لاگ',
    nullable: true,
  })
  indexedAt: string | null;

  /** `info`, `warn` or `error`. */
  @Field(() => String, { description: 'سطح لاگ', nullable: true })
  level: string | null;

  @Field(() => String, { description: 'نام سرویس', nullable: true })
  service: string | null;

  @Field(() => String, { description: 'نام محیط', nullable: true })
  environment: string | null;

  /** `REST`, `GRAPH` or `CORE`. */
  @Field(() => String, { description: 'نوع لاگ', nullable: true })
  kind: string | null;

  /** `inbound` or `outbound`. */
  @Field(() => String, { description: 'جهت لاگ', nullable: true })
  stream: string | null;

  @Field(() => String, { description: 'شناسه رهگیری', nullable: true })
  traceId: string | null;

  @Field(() => String, {nullable:true})
  spanId?: string | null;

  @Field(() => String, {nullable:true})
  messageFingerprint?: string | null;

  @Field(() => String, {nullable:true})
  outcome?: string | null;

  @Field(() => String, { description: 'شناسه درخواست', nullable: true })
  requestId: string | null;

  @Field(() => String, { description: 'شناسه همبستگی', nullable: true })
  correlationId: string | null;

  @Field(() => String, { description: 'متد HTTP', nullable: true })
  method: string | null;

  /** The request url, the GraphQL operation name, or the core url of an outbound call. */
  @Field(() => String, { description: 'مسیر', nullable: true })
  path: string | null;

  @Field(() => String, { description: 'نام عملیات', nullable: true })
  operation: string | null;

  @Field(() => Int, { description: 'کد وضعیت HTTP', nullable: true })
  statusCode: number | null;

  @Field(() => Int, { description: 'مدت زمان (میلی‌ثانیه)', nullable: true })
  durationMs: number | null;

  /** The error the request ended with; null when it succeeded. */
  @Field(() => String, { description: 'پیام لاگ', nullable: true })
  message: string | null;

  @Field(() => String, {
    description: 'نام اپلیکیشن سرویس مرکزی',
    nullable: true,
  })
  coreApp: string | null;

  @Field(() => String, { description: 'نام کاربری', nullable: true })
  username: string | null;

  @Field(() => String, { description: 'نام ویژه محصول', nullable: true })
  productSlug: string | null;

  @Field(() => String, { description: 'نام ویژه زنجیره محصول', nullable: true })
  chainSlug: string | null;
}

/**
 * How to ask for the next page, and the window and page size the search actually used.
 *
 * @example
 * // { hasMore: true, nextCursor: 'eyJ2IjoxLCJzIjpb…', limit: 100,
 * //   from: '2026-10-06T10:00:00.000Z', to: '2026-10-07T10:00:00.000Z' }
 */
@ObjectType('NestInfraLogSearchPagination')
export class LogSearchPaginationType {
  @Field({ description: 'دارای صفحه بعد' })
  hasMore: boolean;

  /** Send back as `cursor` with the same filters; null on the last page. */
  @Field(() => String, { description: 'نشانگر صفحه بعد', nullable: true })
  nextCursor: string | null;

  @Field(() => Int, { description: 'تعداد در صفحه' })
  limit: number;

  @Field({ description: 'از تاریخ' })
  from: string;

  @Field({ description: 'تا تاریخ' })
  to: string;
}

/**
 * One page of `gateway_searchLogs`, newest first.
 *
 * @example
 * // { items: [{ id: 'pX3-…', level: 'error', … }], pagination: { hasMore: false, nextCursor: null, … } }
 */
@ObjectType('NestInfraLogSearchPage')
export class LogSearchPageType {
  @Field(() => [LogEntrySummaryType], { description: 'لاگ‌ها' })
  items: LogEntrySummaryType[];

  @Field(() => LogSearchPaginationType, { description: 'صفحه‌بندی' })
  pagination: LogSearchPaginationType;
}

/**
 * Where the request came from.
 *
 * @example
 * // { ip: '192.0.2.20', forwardedFor: '192.0.2.20, 198.51.100.1', userAgent: 'Mozilla/5.0' }
 */
@ObjectType('NestInfraLogEntryClient')
export class LogEntryClientType {
  @Field(() => String, { description: 'آدرس IP', nullable: true })
  ip: string | null;

  @Field(() => String, {
    description: 'آدرس اصلی درخواست‌دهنده (X-Forwarded-For)',
    nullable: true,
  })
  forwardedFor: string | null;

  @Field(() => String, {
    description: 'نرم‌افزار درخواست‌دهنده (User-Agent)',
    nullable: true,
  })
  userAgent: string | null;
}

/**
 * The caller's token claims; the token itself is never logged.
 *
 * @example
 * // { present: true, scheme: 'Bearer', username: 'example-user', roles: ['support-user'], tokenFingerprint: '3fa9c2d1e0b4a7f6', … }
 */
@ObjectType('NestInfraLogEntryAuth')
export class LogEntryAuthType {
  @Field(() => Boolean, { description: 'ارسال شدن توکن', nullable: true })
  present: boolean | null;

  @Field(() => String, { description: 'نوع احراز هویت', nullable: true })
  scheme: string | null;

  @Field(() => String, {
    description: 'شناسه کاربر توکن (sub)',
    nullable: true,
  })
  subject: string | null;

  @Field(() => String, { description: 'نام کاربری', nullable: true })
  username: string | null;

  @Field(() => String, { description: 'شناسه کلاینت', nullable: true })
  clientId: string | null;

  @Field(() => String, { description: 'صادرکننده', nullable: true })
  issuer: string | null;

  @Field(() => [String], { description: 'نقش‌ها' })
  roles: string[];

  @Field(() => String, { description: 'زمان صدور', nullable: true })
  issuedAt: string | null;

  @Field(() => String, { description: 'زمان انقضای توکن', nullable: true })
  expiresAt: string | null;

  /** A truncated SHA-256 of the token: ties records to one credential, useless as one. */
  @Field(() => String, { description: 'اثر انگشت توکن', nullable: true })
  tokenFingerprint: string | null;
}

/**
 * The product and chain of the request.
 *
 * @example
 * // { productId: '42', productSlug: 'example-product', chainId: '7', chainSlug: 'main' }
 */
@ObjectType('NestInfraLogEntryPlatform')
export class LogEntryPlatformType {
  @Field(() => String, { description: 'شناسه محصول', nullable: true })
  productId: string | null;

  @Field(() => String, { description: 'نام ویژه محصول', nullable: true })
  productSlug: string | null;

  @Field(() => String, { description: 'شناسه زنجیره محصول', nullable: true })
  chainId: string | null;

  @Field(() => String, { description: 'نام ویژه زنجیره محصول', nullable: true })
  chainSlug: string | null;
}

/**
 * The core application and operation type of an outbound call.
 *
 * @example
 * // { app: 'payment', operationType: 'COMMAND' }
 */
@ObjectType('NestInfraLogEntryCore')
export class LogEntryCoreType {
  @Field(() => String, { description: 'اپلیکیشن سرویس مرکزی', nullable: true })
  app: string | null;

  @Field(() => String, { description: 'نوع عملیات', nullable: true })
  operationType: string | null;
}

/**
 * One record with its full context, for the panel's detail view. The bodies are masked.
 *
 * @example
 * // { id: 'pX3-…', traceId: '8f3a7c1e-…', statusCode: 500, requestBody: { amount: 1000, password: '*******' },
 * //   client: { ip: '192.0.2.20', … }, auth: { username: 'example-user', … }, platform: null, core: null, … }
 */
@ObjectType('NestInfraLogEntry')
export class LogEntryType extends LogEntrySummaryType {
  @Field(() => GraphQLJSON, { description: 'بدنه درخواست', nullable: true })
  requestBody: unknown;

  @Field(() => GraphQLJSON, { description: 'بدنه پاسخ', nullable: true })
  responseBody: unknown;

  @Field(() => LogEntryClientType, {
    description: 'اطلاعات کلاینت درخواست',
    nullable: true,
  })
  client: LogEntryClientType | null;

  @Field(() => LogEntryAuthType, {
    description: 'اطلاعات احراز هویت',
    nullable: true,
  })
  auth: LogEntryAuthType | null;

  @Field(() => LogEntryPlatformType, {
    description: 'اطلاعات پلتفرم',
    nullable: true,
  })
  platform: LogEntryPlatformType | null;

  @Field(() => LogEntryCoreType, {
    description: 'اطلاعات فراخوانی سرویس مرکزی',
    nullable: true,
  })
  core: LogEntryCoreType | null;
}
