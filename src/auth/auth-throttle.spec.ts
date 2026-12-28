import {
  DEFAULT_SWEEP_INTERVAL,
  ThrottlerStorageService,
} from '@nestjs/throttler';

describe('ThrottlerStorageService', () => {
  let storage: ThrottlerStorageService;

  beforeEach(() => {
    jest.useFakeTimers();
    storage = new ThrottlerStorageService();
  });

  afterEach(() => {
    storage.onApplicationShutdown();
    jest.useRealTimers();
  });

  it('expires hit counts per key when another key leaves a block', async () => {
    const ttl = 1_000;
    const blockDuration = 500;
    const throttlerName = 'default';

    await storage.increment('key-a', ttl, 1, blockDuration, throttlerName);
    const blocked = await storage.increment(
      'key-a',
      ttl,
      1,
      blockDuration,
      throttlerName,
    );
    expect(blocked.isBlocked).toBe(true);

    await storage.increment('key-b', ttl, 10, blockDuration, throttlerName);

    jest.advanceTimersByTime(blockDuration + 1);
    const unblocked = await storage.increment(
      'key-a',
      ttl,
      1,
      blockDuration,
      throttlerName,
    );
    expect(unblocked.isBlocked).toBe(false);

    jest.advanceTimersByTime(ttl - blockDuration + 1);
    const keyBAfterExpiry = await storage.increment(
      'key-b',
      ttl,
      10,
      blockDuration,
      throttlerName,
    );
    expect(keyBAfterExpiry.totalHits).toBe(1);
  });

  it('evicts idle records after their hit expirations and a sweep', async () => {
    const ttl = 1_000;
    const key = 'idle-key';

    await storage.increment(key, ttl, 10, ttl, 'default');
    expect(storage.storage.has(key)).toBe(true);

    jest.advanceTimersByTime(ttl + DEFAULT_SWEEP_INTERVAL);

    expect(storage.storage.has(key)).toBe(false);
  });
});
