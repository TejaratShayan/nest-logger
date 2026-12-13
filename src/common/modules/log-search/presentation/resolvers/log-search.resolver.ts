import { CanActivate, Type, UseGuards } from '@nestjs/common';
import { Args, Query, Resolver } from '@nestjs/graphql';
import { SearchLogsUseCase } from '../../application/search-logs/search-logs.usecase';
import { GetLogEntryUseCase } from '../../application/get-log-entry/get-log-entry.usecase';
import { SearchLogsInputDto } from '../../dto/request/search-logs.input';
import { GetLogEntryInputDto } from '../../dto/request/get-log-entry.input';
import { LogEntryType, LogSearchPageType } from '../../dto/response/log-entry.types';
import { toSearchLogsInput } from './log-search-input.mapper';

export interface LogSearchResolverOptions {
  prefix: string;
  /** Must authenticate and authorize privileged log readers. No public log endpoint. */
  guard: Type<CanActivate>;
  /** Consumer's validation decorator, e.g. ValidateGraphqlInput(LogSearchValidationException). */
  validation: ClassDecorator;
  authorizationMetadata?: ClassDecorator;
}

/** Explicit opt-in: register the returned class as a provider in the consumer's GraphQL module. */
export function createLogSearchResolver(options: LogSearchResolverOptions): Type<unknown> {
  if (!options.guard || typeof options.guard.prototype?.canActivate !== 'function') {
    throw new Error('An authorization guard is required for log search');
  }
  if (typeof options.validation !== 'function') throw new Error('Log search validation is required');
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(options.prefix)) throw new Error('Invalid GraphQL log query prefix');

  @Resolver()
  @UseGuards(options.guard)
  class NestInfraLogSearchResolver {
    constructor(private readonly searchLogs: SearchLogsUseCase, private readonly getLogEntry: GetLogEntryUseCase) {}

    @Query(() => LogSearchPageType, { name: options.prefix + '_searchLogs' })
    search(@Args('input', { type: () => SearchLogsInputDto, nullable: true }) input?: SearchLogsInputDto): Promise<LogSearchPageType> {
      return this.searchLogs.execute(toSearchLogsInput(input));
    }

    @Query(() => LogEntryType, { name: options.prefix + '_logEntry' })
    entry(@Args('input', { type: () => GetLogEntryInputDto }) input: GetLogEntryInputDto): Promise<LogEntryType> {
      return this.getLogEntry.execute({ id: input.id });
    }
  }

  options.authorizationMetadata?.(NestInfraLogSearchResolver);
  options.validation(NestInfraLogSearchResolver);
  return NestInfraLogSearchResolver;
}
