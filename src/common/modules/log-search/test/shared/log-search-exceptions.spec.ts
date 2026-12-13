import { HttpStatus } from '@nestjs/common';
import {
  LogSearchErrorCode,
  LogSearchErrorCodeMap,
  LogSearchValidationErrorCode,
  LogSearchValidationErrorCodeMap,
} from '../../enums/log-search-error-code.enum';
import { LogSearchException } from '../../exceptions/log-search.exception';
import { LogSearchValidationException } from '../../exceptions/log-search-validation.exception';

describe('log-search error codes and exceptions', () => {
  it('maps every business code to a Persian message and a status', () => {
    for (const code of Object.values(LogSearchErrorCode)) {
      expect(LogSearchErrorCodeMap[code].message).toMatch(/[؀-ۿ]/);
      expect(LogSearchErrorCodeMap[code].status).toBeGreaterThanOrEqual(400);
    }
  });

  it('maps every validation code to a Persian message', () => {
    for (const code of Object.values(LogSearchValidationErrorCode)) {
      expect(LogSearchValidationErrorCodeMap[code].message).toMatch(/[؀-ۿ]/);
    }
  });

  it.each([
    [LogSearchErrorCode.LOG_1001, HttpStatus.NOT_FOUND],
    [LogSearchErrorCode.LOG_1002, HttpStatus.BAD_GATEWAY],
    [LogSearchErrorCode.LOG_1004, HttpStatus.SERVICE_UNAVAILABLE],
    [LogSearchErrorCode.LOG_1005, HttpStatus.SERVICE_UNAVAILABLE],
    [LogSearchErrorCode.LOG_1006, HttpStatus.GATEWAY_TIMEOUT],
    [LogSearchErrorCode.LOG_1008, HttpStatus.BAD_REQUEST],
    [LogSearchErrorCode.LOG_1016, HttpStatus.INTERNAL_SERVER_ERROR],
  ])(
    'LogSearchException %s answers %s with the map message',
    (code, status) => {
      const error = new LogSearchException({ devKey: code });

      expect(error.getStatus()).toBe(status);
      expect(error.getResponse()).toMatchObject({
        devKey: code,
        message: LogSearchErrorCodeMap[code].message,
        statusCode: status,
      });
      expect(error.traceId).toEqual(expect.any(String));
    },
  );

  it('keeps an explicit message and details', () => {
    const error = new LogSearchException({
      devKey: LogSearchErrorCode.LOG_1009,
      message: 'بازه طولانی',
      data: { maxDays: 31 },
    });

    expect(error.getResponse()).toMatchObject({
      message: 'بازه طولانی',
      details: { maxDays: 31 },
    });
  });

  it('LogSearchValidationException is a 400 that names the field', () => {
    const error = new LogSearchValidationException({
      message: 'شناسه ردیابی نامعتبر است',
      devKey: LogSearchValidationErrorCode.VLD_LOG_1003,
      propertyKey: 'traceId',
    });

    expect(error.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect(error.getResponse()).toMatchObject({
      devKey: 'VLD_LOG_1003',
      propertyKey: 'traceId',
      message: 'شناسه ردیابی نامعتبر است',
    });
  });
});
