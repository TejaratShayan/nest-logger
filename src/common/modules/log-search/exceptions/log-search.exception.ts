import { HttpStatus } from '@nestjs/common';
import { NestInfraBaseException } from '@nest-infra/exception';
import {
  LogSearchErrorCode,
  LogSearchErrorCodeMap,
} from '../enums/log-search-error-code.enum';

/**
 * A business refusal of the log-search module. The Persian message and the HTTP status come from
 * `LogSearchErrorCodeMap`, so a throw site only names its devKey.
 *
 * It is also what every Elasticsearch failure is turned into: the caller sees the devKey and the
 * Persian message, never the Elasticsearch URL, credentials or raw error.
 *
 * @example
 * throw new LogSearchException({ devKey: LogSearchErrorCode.LOG_1001 });
 * // 404, message 'لاگ یافت نشد', devKey 'LOG_1001'
 */
export class LogSearchException extends NestInfraBaseException {
  /**
   * @param args.devKey - The refusal's code; it picks the message and the status.
   * @param args.message - Optional override of the map's message.
   * @param args.data - Optional details, returned to the caller under `details`.
   */
  constructor(args: {
    devKey: LogSearchErrorCode;
    message?: string;
    data?: object;
  }) {
    const record = LogSearchErrorCodeMap[args.devKey];

    super({
      message: args.message || record?.message || 'Log search error',
      httpStatus: record?.status || HttpStatus.INTERNAL_SERVER_ERROR,
      devKey: args.devKey,
      ...(args.data !== undefined && { data: args.data }),
    });
  }
}
