import { setImmediate as nextTurn } from 'node:timers/promises';
import { describe, expect, it, vi } from 'vitest';
import { SaveCoordinator } from '../../apps/game-server/src/save-coordinator';

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((success, failure) => { resolve = success; reject = failure; });
  return { promise, resolve, reject };
}

describe('bounded campaign saves', () => {
  it('captures only the latest state once for a synchronous command burst', async () => {
    let tick = 0;
    const captured: number[] = [];
    const write = vi.fn(async () => { captured.push(tick); });
    const save = new SaveCoordinator(write, vi.fn());
    const requests: Promise<void>[] = [];
    for (tick = 1; tick <= 100; tick++) requests.push(save.request());
    tick = 100;
    expect(write).not.toHaveBeenCalled();
    expect(new Set(requests).size).toBe(1);
    await Promise.all(requests);
    await save.flush();
    expect(captured).toEqual([100]);
    expect(write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ coalescedRequests: 99 }));
    expect(save.stats).toMatchObject({ activeSaves: 0, pendingSaves: 0, requestedSaves: 100,
      completedSaves: 1, coalescedRequests: 99, failedSaves: 0 });
  });

  it('bounds slow storage to one active write and one deferred capture, and waits for the correct save', async () => {
    let tick = 1;
    const firstDisk = deferred();
    const secondDisk = deferred();
    const captures: number[] = [];
    let concurrent = 0;
    let maximumConcurrent = 0;
    const save = new SaveCoordinator(async () => {
      captures.push(tick);
      maximumConcurrent = Math.max(maximumConcurrent, ++concurrent);
      await (captures.length === 1 ? firstDisk.promise : secondDisk.promise);
      concurrent--;
    }, vi.fn());
    const first = save.request();
    await nextTurn();
    expect(captures).toEqual([1]);
    const pending: Promise<void>[] = [];
    for (tick = 2; tick <= 1_000; tick++) pending.push(save.request());
    expect(captures).toEqual([1]);
    expect(new Set(pending).size).toBe(1);
    expect(save.stats).toMatchObject({ activeSaves: 1, pendingSaves: 1 });
    const completed = vi.fn();
    void pending[0].then(completed);
    tick = 1_001; // Shutdown/last join must capture the newest state after I/O frees up.
    const final = save.request();
    firstDisk.resolve();
    await first;
    expect(completed).not.toHaveBeenCalled();
    await nextTurn();
    expect(captures).toEqual([1, 1_001]);
    expect(completed).not.toHaveBeenCalled();
    secondDisk.resolve();
    await final;
    await save.flush();
    expect(completed).toHaveBeenCalledOnce();
    expect(maximumConcurrent).toBe(1);
    expect(save.stats.completedSaves).toBe(2);
  });

  it('does not silently report a failed final save as successfully flushed', async () => {
    const error = new Error('Disk unavailable');
    const write = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(undefined);
    const failed = vi.fn();
    const save = new SaveCoordinator(write, failed);
    await expect(save.request()).rejects.toBe(error);
    await expect(save.flush()).rejects.toBe(error);
    expect(failed).toHaveBeenCalledExactlyOnceWith(error);
    await save.request();
    await expect(save.flush()).resolves.toBeUndefined();
    expect(save.stats).toMatchObject({ completedSaves: 1, failedSaves: 1 });
  });

  it('continues saving a pending request after an earlier failure, even if logging also fails', async () => {
    const disk = deferred();
    const error = new Error('First write failed');
    const write = vi.fn().mockImplementationOnce(() => disk.promise).mockResolvedValue(undefined);
    const log = vi.fn(() => { throw new Error('Diagnostic sink failed'); });
    const save = new SaveCoordinator(write, log);
    const first = save.request();
    await nextTurn();
    const final = save.request();
    disk.reject(error);
    await expect(first).rejects.toBe(error);
    await final;
    await save.flush();
    expect(write).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledOnce();
    expect(save.stats).toMatchObject({ activeSaves: 0, pendingSaves: 0, completedSaves: 1, failedSaves: 1 });
  });

  it('flush waits for a scheduled capture and handles synchronous snapshot failures', async () => {
    const error = new Error('Snapshot invalid');
    const save = new SaveCoordinator(() => { throw error; }, vi.fn());
    void save.request();
    await expect(save.flush()).rejects.toBe(error);
    expect(save.stats.failedSaves).toBe(1);
  });
});
