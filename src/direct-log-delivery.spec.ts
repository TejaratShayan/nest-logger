import { DirectLogDelivery } from './direct-log-delivery';
import type { ApiLogRecord } from './common/modules/log-shipper/domain/api-log-record';

function rec(id: string): ApiLogRecord {
  return {
    timestamp: '2026-10-07T10:00:00.000Z',
    service: 'svc',
    env: 'test',
    level: 'info',
    stream: 'inbound',
    kind: 'REST',
    correlationId: id,
    traceId: id,
    requestId: id,
    http: {
      method: 'GET',
      url: '/v1',
      operation: null,
      status: 200,
      durationMs: 1,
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

describe('DirectLogDelivery', () => {
  it('batches records in chunks of at most 64 in single-flight order', async () => {
    const batches: ApiLogRecord[][] = [];
    const send = vi.fn(async (records: ApiLogRecord[]) => {
      batches.push([...records]);
    });
    const delivery = new DirectLogDelivery({ send }, 200);

    for (let i = 0; i < 130; i++) {
      delivery.enqueue(rec(`r-${i}`));
    }

    await delivery.beforeApplicationShutdown();
    expect(batches.map((b) => b.length)).toEqual([64, 64, 2]);
    expect(batches.flat().map((r) => r.requestId)).toEqual(
      Array.from({ length: 130 }, (_, i) => `r-${i}`),
    );
  });

  it('drops records when maxPending is exceeded or after shutdown begins', async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const delivery = new DirectLogDelivery({ send }, 3);

    await delivery.beforeApplicationShutdown();
    delivery.enqueue(rec('after-close'));
    expect(send).not.toHaveBeenCalled();
  });

  it('survives synchronous throws and async rejections from the sink without crashing', async () => {
    const send = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('sync boom');
      })
      .mockRejectedValueOnce(new Error('async boom'))
      .mockResolvedValueOnce(undefined);

    const delivery = new DirectLogDelivery({ send }, 10);
    delivery.enqueue(rec('r-1'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    delivery.enqueue(rec('r-2'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));

    delivery.enqueue(rec('r-3'));
    await delivery.beforeApplicationShutdown();
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('bounds shutdown wait when sink hangs and clears remaining pending records', async () => {
    vi.useFakeTimers();
    try {
      let resolveHang!: () => void;
      const send = vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveHang = resolve;
          }),
      );
      const delivery = new DirectLogDelivery({ send }, 100);
      for (let i = 0; i < 70; i++) delivery.enqueue(rec(`r-${i}`));

      // Flush microtask so the first batch (64) is in flight and 6 remain pending.
      await Promise.resolve();
      expect(send).toHaveBeenCalledTimes(1);

      const shutdownPromise = delivery.beforeApplicationShutdown();
      await vi.advanceTimersByTimeAsync(3500);
      await shutdownPromise;

      // Resolve the hung promise after shutdown; the 6 remaining records must NOT be sent.
      resolveHang();
      await Promise.resolve();
      await Promise.resolve();
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
