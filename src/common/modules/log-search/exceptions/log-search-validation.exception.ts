import { HttpStatus } from '@nestjs/common';
import { NestInfraBaseException } from '@nest-infra/exception';
import { LogSearchValidationErrorCode } from '../enums/log-search-error-code.enum';

/**
 * A rejected log-search input field (`VLD_LOG_*`), always 400. `ValidateGraphqlInput` builds it
 * from the first failing `*Fa` rule of `SearchLogsInput` or `GetLogEntryInput`.
 *
 * @example
 * new LogSearchValidationException({
 *   message: 'شناسه ردیابی نامعتبر است',
 *   devKey: LogSearchValidationErrorCode.VLD_LOG_1003,
 *   propertyKey: 'traceId',
 * });
 */
export class LogSearchValidationException extends NestInfraBaseException {
  /**
   * @param args.message - The Persian message the failing rule produced.
   * @param args.devKey - The rule's `VLD_LOG_*` code.
   * @param args.propertyKey - The input field that failed.
   */
  constructor(args: {
    message: string;
    devKey: LogSearchValidationErrorCode;
    propertyKey: string;
  }) {
    super({
      message: args.message,
      httpStatus: HttpStatus.BAD_REQUEST,
      devKey: args.devKey,
      propertyKey: args.propertyKey,
    });
  }
}
