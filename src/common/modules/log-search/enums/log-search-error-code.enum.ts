import { HttpStatus } from '@nestjs/common';

/**
 * Business refusals of the log-search module (`LOG_1XXX`). Each throw site has its own code.
 *
 * - `LOG_1001` the log entry asked for does not exist (404).
 * - `LOG_1002` Elasticsearch answered with an error status (502).
 * - `LOG_1004` log search is not configured: no `GATEWAY_ELASTICSEARCH_URL`, or a
 *   `GATEWAY_FLUENT_PREFIX` that cannot name an index (503).
 * - `LOG_1005` Elasticsearch could not be reached (503).
 * - `LOG_1006` Elasticsearch did not answer within `GATEWAY_ELASTICSEARCH_TIMEOUT_MS` (504).
 * - `LOG_1007` Elasticsearch answered JSON that is not a search result (502).
 * - `LOG_1008` `from` is after `to` (400).
 * - `LOG_1009` the time window is wider than `GATEWAY_ELASTICSEARCH_MAX_RANGE_DAYS` (400).
 * - `LOG_1010` `limit` is above `GATEWAY_ELASTICSEARCH_MAX_RESULTS` (400).
 * - `LOG_1011` the pagination cursor is not one this API produced (400).
 * - `LOG_1012` / `LOG_1013` `from` / `to` is not a real calendar instant, e.g. 2026-02-30 (400).
 * - `LOG_1014` Elasticsearch stopped the search at its own time limit (504).
 * - `LOG_1015` the search step ran without the criteria the step before it resolves (500).
 * - `LOG_1016` / `LOG_1017` the search / detail workflow ended without its result (500).
 * - `LOG_1018` a page that has more records ended on a record without sort values (502).
 * - `LOG_1019` the answer was not JSON, or did not come from Elasticsearch (502).
 *
 * @example
 * throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1001 }); // 404
 */
export enum LogSearchErrorCode {
  LOG_1001 = 'LOG_1001',
  LOG_1002 = 'LOG_1002',
  LOG_1004 = 'LOG_1004',
  LOG_1005 = 'LOG_1005',
  LOG_1006 = 'LOG_1006',
  LOG_1007 = 'LOG_1007',
  LOG_1008 = 'LOG_1008',
  LOG_1009 = 'LOG_1009',
  LOG_1010 = 'LOG_1010',
  LOG_1011 = 'LOG_1011',
  LOG_1012 = 'LOG_1012',
  LOG_1013 = 'LOG_1013',
  LOG_1014 = 'LOG_1014',
  LOG_1015 = 'LOG_1015',
  LOG_1016 = 'LOG_1016',
  LOG_1017 = 'LOG_1017',
  LOG_1018 = 'LOG_1018',
  LOG_1019 = 'LOG_1019',
}

/**
 * Persian message and HTTP status of every `LogSearchErrorCode`; `LogSearchException` reads it.
 *
 * @example
 * LogSearchErrorCodeMap[LogSearchErrorCode.LOG_1005].status; // HttpStatus.SERVICE_UNAVAILABLE
 */
export const LogSearchErrorCodeMap: Record<
  LogSearchErrorCode,
  { message: string; status: HttpStatus }
> = {
  [LogSearchErrorCode.LOG_1001]: {
    message: 'لاگ یافت نشد',
    status: HttpStatus.NOT_FOUND,
  },
  [LogSearchErrorCode.LOG_1002]: {
    message: 'جستجوی لاگ با خطا مواجه شد',
    status: HttpStatus.BAD_GATEWAY,
  },
  [LogSearchErrorCode.LOG_1004]: {
    message: 'سرویس جستجوی لاگ پیکربندی نشده است',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  [LogSearchErrorCode.LOG_1005]: {
    message: 'سرویس جستجوی لاگ در دسترس نیست',
    status: HttpStatus.SERVICE_UNAVAILABLE,
  },
  [LogSearchErrorCode.LOG_1006]: {
    message: 'سرویس جستجوی لاگ در زمان مجاز پاسخ نداد',
    status: HttpStatus.GATEWAY_TIMEOUT,
  },
  [LogSearchErrorCode.LOG_1007]: {
    message: 'پاسخ سرویس جستجوی لاگ نامعتبر است',
    status: HttpStatus.BAD_GATEWAY,
  },
  [LogSearchErrorCode.LOG_1008]: {
    message: 'تاریخ شروع باید قبل از تاریخ پایان باشد',
    status: HttpStatus.BAD_REQUEST,
  },
  [LogSearchErrorCode.LOG_1009]: {
    message: 'بازه زمانی جستجو بیش از حد مجاز است',
    status: HttpStatus.BAD_REQUEST,
  },
  [LogSearchErrorCode.LOG_1010]: {
    message: 'تعداد نتایج درخواستی بیش از حد مجاز است',
    status: HttpStatus.BAD_REQUEST,
  },
  [LogSearchErrorCode.LOG_1011]: {
    message: 'نشانگر صفحه نامعتبر است',
    status: HttpStatus.BAD_REQUEST,
  },
  [LogSearchErrorCode.LOG_1012]: {
    message: 'تاریخ شروع نامعتبر است',
    status: HttpStatus.BAD_REQUEST,
  },
  [LogSearchErrorCode.LOG_1013]: {
    message: 'تاریخ پایان نامعتبر است',
    status: HttpStatus.BAD_REQUEST,
  },
  [LogSearchErrorCode.LOG_1014]: {
    message: 'جستجوی لاگ در زمان مجاز کامل نشد',
    status: HttpStatus.GATEWAY_TIMEOUT,
  },
  [LogSearchErrorCode.LOG_1015]: {
    message: 'شرایط جستجوی لاگ آماده نشد',
    status: HttpStatus.INTERNAL_SERVER_ERROR,
  },
  [LogSearchErrorCode.LOG_1016]: {
    message: 'نتیجه جستجوی لاگ آماده نشد',
    status: HttpStatus.INTERNAL_SERVER_ERROR,
  },
  [LogSearchErrorCode.LOG_1017]: {
    message: 'جزئیات لاگ آماده نشد',
    status: HttpStatus.INTERNAL_SERVER_ERROR,
  },
  [LogSearchErrorCode.LOG_1018]: {
    message: 'پاسخ سرویس جستجوی لاگ نشانگر صفحه بعد را ندارد',
    status: HttpStatus.BAD_GATEWAY,
  },
  [LogSearchErrorCode.LOG_1019]: {
    message: 'پاسخ سرویس جستجوی لاگ قابل خواندن نیست',
    status: HttpStatus.BAD_GATEWAY,
  },
};

/**
 * Validation refusals of the log-search inputs (`VLD_LOG_1XXX`), all answered as 400. One code per
 * field rule, in the order the fields appear in `SearchLogsInput` and `GetLogEntryInput`.
 *
 * @example
 * new LogSearchValidationException({ message, devKey: LogSearchValidationErrorCode.VLD_LOG_1003, propertyKey: 'traceId' });
 */
export enum LogSearchValidationErrorCode {
  VLD_LOG_1001 = 'VLD_LOG_1001',
  VLD_LOG_1002 = 'VLD_LOG_1002',
  VLD_LOG_1003 = 'VLD_LOG_1003',
  VLD_LOG_1004 = 'VLD_LOG_1004',
  VLD_LOG_1005 = 'VLD_LOG_1005',
  VLD_LOG_1006 = 'VLD_LOG_1006',
  VLD_LOG_1007 = 'VLD_LOG_1007',
  VLD_LOG_1008 = 'VLD_LOG_1008',
  VLD_LOG_1009 = 'VLD_LOG_1009',
  VLD_LOG_1010 = 'VLD_LOG_1010',
  VLD_LOG_1011 = 'VLD_LOG_1011',
  VLD_LOG_1012 = 'VLD_LOG_1012',
  VLD_LOG_1013 = 'VLD_LOG_1013',
  VLD_LOG_1014 = 'VLD_LOG_1014',
  VLD_LOG_1015 = 'VLD_LOG_1015',
  VLD_LOG_1016 = 'VLD_LOG_1016',
  VLD_LOG_1017 = 'VLD_LOG_1017',
  VLD_LOG_1018 = 'VLD_LOG_1018',
  VLD_LOG_1019 = 'VLD_LOG_1019',
  VLD_LOG_1020 = 'VLD_LOG_1020',
  VLD_LOG_1021 = 'VLD_LOG_1021',
  VLD_LOG_1022 = 'VLD_LOG_1022',
  VLD_LOG_1023 = 'VLD_LOG_1023',
  VLD_LOG_1024 = 'VLD_LOG_1024',
  VLD_LOG_1025 = 'VLD_LOG_1025',
  VLD_LOG_1026 = 'VLD_LOG_1026',
  VLD_LOG_1027 = 'VLD_LOG_1027',
  VLD_LOG_1028 = 'VLD_LOG_1028',
  VLD_LOG_1029 = 'VLD_LOG_1029',
  VLD_LOG_1030 = 'VLD_LOG_1030',
  VLD_LOG_1031 = 'VLD_LOG_1031',
  VLD_LOG_1032 = 'VLD_LOG_1032',
  VLD_LOG_1033 = 'VLD_LOG_1033',
  VLD_LOG_1034 = 'VLD_LOG_1034',
  VLD_LOG_1035 = 'VLD_LOG_1035',
  VLD_LOG_1036 = 'VLD_LOG_1036',
  VLD_LOG_1037 = 'VLD_LOG_1037',
  VLD_LOG_1038 = 'VLD_LOG_1038',
  VLD_LOG_1039 = 'VLD_LOG_1039',
  VLD_LOG_1040 = 'VLD_LOG_1040',
  VLD_LOG_1041 = 'VLD_LOG_1041',
  VLD_LOG_1042 = 'VLD_LOG_1042',
  VLD_LOG_1043 = 'VLD_LOG_1043',
  VLD_LOG_1044 = 'VLD_LOG_1044',
  VLD_LOG_1045 = 'VLD_LOG_1045',
  VLD_LOG_1046 = 'VLD_LOG_1046',
  VLD_LOG_1047 = 'VLD_LOG_1047',
  VLD_LOG_1048 = 'VLD_LOG_1048',
  VLD_LOG_1049 = 'VLD_LOG_1049',
  VLD_LOG_1050 = 'VLD_LOG_1050',
  VLD_LOG_1051 = 'VLD_LOG_1051',
  VLD_LOG_1052 = 'VLD_LOG_1052',
  VLD_LOG_1053 = 'VLD_LOG_1053',
  VLD_LOG_1054 = 'VLD_LOG_1054',
  VLD_LOG_1055 = 'VLD_LOG_1055',
}

/**
 * Persian message of every `LogSearchValidationErrorCode`.
 *
 * @example
 * LogSearchValidationErrorCodeMap[LogSearchValidationErrorCode.VLD_LOG_1023].message; // 'کد وضعیت باید عدد صحیح باشد'
 */
export const LogSearchValidationErrorCodeMap: Record<
  LogSearchValidationErrorCode,
  { message: string }
> = {
  [LogSearchValidationErrorCode.VLD_LOG_1001]: {
    message: 'شناسه ردیابی باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1002]: {
    message: 'شناسه ردیابی بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1003]: {
    message: 'شناسه ردیابی نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1004]: {
    message: 'شناسه درخواست باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1005]: {
    message: 'شناسه درخواست بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1006]: {
    message: 'شناسه درخواست نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1007]: {
    message: 'شناسه همبستگی باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1008]: {
    message: 'شناسه همبستگی بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1009]: {
    message: 'شناسه همبستگی نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1010]: {
    message: 'نام سرویس باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1011]: {
    message: 'نام سرویس بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1012]: {
    message: 'نام سرویس نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1013]: {
    message: 'نام محیط باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1014]: {
    message: 'نام محیط بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1015]: {
    message: 'نام محیط نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1016]: {
    message: 'سطح لاگ نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1017]: {
    message: 'نوع لاگ نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1018]: {
    message: 'جهت لاگ نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1019]: {
    message: 'متد HTTP نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1020]: {
    message: 'مسیر باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1021]: {
    message: 'مسیر نباید خالی باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1022]: {
    message: 'مسیر بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1023]: {
    message: 'کد وضعیت باید عدد صحیح باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1024]: {
    message: 'کد وضعیت نباید کمتر از ۱۰۰ باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1025]: {
    message: 'کد وضعیت نباید بیشتر از ۵۹۹ باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1026]: {
    message: 'نام عملیات باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1027]: {
    message: 'نام عملیات نباید خالی باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1028]: {
    message: 'نام عملیات بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1029]: {
    message: 'نام اپلیکیشن کور باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1030]: {
    message: 'نام اپلیکیشن کور بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1031]: {
    message: 'نام اپلیکیشن کور نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1032]: {
    message: 'نام کاربری باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1033]: {
    message: 'نام کاربری نباید خالی باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1034]: {
    message: 'نام کاربری بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1035]: {
    message: 'نام ویژه محصول باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1036]: {
    message: 'نام ویژه محصول بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1037]: {
    message: 'نام ویژه محصول نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1038]: {
    message: 'نام ویژه لاین محصول باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1039]: {
    message: 'نام ویژه لاین محصول بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1040]: {
    message: 'نام ویژه لاین محصول نامعتبر است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1041]: {
    message: 'متن خطا باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1042]: {
    message: 'متن خطا نباید خالی باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1043]: {
    message: 'متن خطا بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1044]: {
    message: 'عبارت جستجو باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1045]: {
    message: 'عبارت جستجو نباید خالی باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1046]: {
    message: 'عبارت جستجو بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1047]: {
    message: 'تاریخ شروع باید تاریخ ISO 8601 باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1048]: {
    message: 'تاریخ پایان باید تاریخ ISO 8601 باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1049]: {
    message: 'تعداد نتایج باید عدد صحیح باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1050]: {
    message: 'تعداد نتایج باید حداقل ۱ باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1051]: {
    message: 'نشانگر صفحه باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1052]: {
    message: 'نشانگر صفحه نباید خالی باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1053]: {
    message: 'نشانگر صفحه بیش از حد مجاز طولانی است',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1054]: {
    message: 'شناسه لاگ باید رشته باشد',
  },
  [LogSearchValidationErrorCode.VLD_LOG_1055]: {
    message: 'شناسه لاگ نامعتبر است',
  },
};
