import { ILogSink } from '../application/ports/log-sink.port';
import { ApiLogRecord } from '../domain/api-log-record';
import { ApiLogConsumer } from '../infrastructure/queue/api-log.consumer';
import { Job } from 'bullmq';

function makeRecord(): ApiLogRecord {
  return {
    timestamp: '2026-09-08T10:00:00.000Z',
    service: 'gateway',
    env: 'test',
    level: 'info',
    stream: 'inbound',
    kind: 'REST',
    correlationId: 'corr-1',
    traceId: 'corr-1',
    requestId: 'req-1',
    http: {
      method: 'GET',
      url: '/v1/test',
      operation: null,
      status: 200,
      durationMs: 5,
      requestBody: null,
      responseBody: null,
      error: null,
    },
    client: null,
    auth: null,
    platform: null,
    core: null,
  };
}

function makeJob(record: ApiLogRecord): Job<ApiLogRecord> {
  return { data: record } as Job<ApiLogRecord>;
}

describe('ApiLogConsumer', () => {
  it('record ro be sink midade', async () => {
    const sink: ILogSink = { send: vi.fn().mockResolvedValue(undefined) };
    const record = makeRecord();

    await new ApiLogConsumer(sink).process(makeJob(record));

    expect(sink.send).toHaveBeenCalledWith([record]);
  });

  it('khataye sink ro dobare partab mikone ta BullMQ retry kone', async () => {
    const sink: ILogSink = {
      send: vi.fn().mockRejectedValue(new Error('fluent down')),
    };

    await expect(
      new ApiLogConsumer(sink).process(makeJob(makeRecord())),
    ).rejects.toThrow('fluent down');
  });
});
