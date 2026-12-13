import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { createLogSearchResolver } from './log-search.resolver';
import { SearchLogsUseCase } from '../../application/search-logs/search-logs.usecase';
import { GetLogEntryUseCase } from '../../application/get-log-entry/get-log-entry.usecase';

class SupportGuard { canActivate() { return false; } }

describe('guarded log search resolver', () => {
  it('requires an authorization guard and a validation decorator', () => {
    expect(() => createLogSearchResolver({prefix:'gateway',guard:undefined as never,validation:()=>{}})).toThrow('guard');
    expect(() => createLogSearchResolver({prefix:'gateway',guard:SupportGuard,validation:undefined as never})).toThrow('validation');
  });
  it('preserves guard metadata and forwards normalized input to existing use cases', async () => {
    const validation=vi.fn();
    const Resolver=createLogSearchResolver({prefix:'example_app',guard:SupportGuard,validation});
    expect(Reflect.getMetadata(GUARDS_METADATA,Resolver)).toEqual([SupportGuard]);
    expect(validation).toHaveBeenCalledWith(Resolver);
    const search={execute:vi.fn(async input=>input)};
    const get={execute:vi.fn(async input=>input)};
    const resolver=new Resolver(search as unknown as SearchLogsUseCase,get as unknown as GetLogEntryUseCase) as any;
    await resolver.search({traceId:'trace-1',level:null});
    expect(search.execute.mock.calls[0][0].filters.traceId).toBe('trace-1');
    expect(search.execute.mock.calls[0][0].filters.level).toBeUndefined();
    await resolver.entry({id:'doc-1'});
    expect(get.execute).toHaveBeenCalledWith({id:'doc-1'});
  });
});
