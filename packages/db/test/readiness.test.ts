import { expect, it, vi } from 'vitest';
import { createReadinessCheck } from '../src';

it('bounds stalled readiness checks, shares the query and recovers', async () => {
  vi.useFakeTimers();
  try {
    let resume!: () => void;
    const stalled = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const check = vi.fn().mockReturnValueOnce(stalled).mockResolvedValue(undefined);
    const ready = createReadinessCheck(check);
    const requests = Promise.all([ready(), ready()]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await requests).toEqual([false, false]);
    expect(check).toHaveBeenCalledTimes(1);
    resume();
    await vi.advanceTimersByTimeAsync(0);
    expect(await ready()).toBe(true);
    expect(check).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
