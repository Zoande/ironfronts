import { mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GamePersistence, type PersistedGame } from '../../apps/game-server/src/persistence';
import { fixture } from '../helpers/simulation';

vi.mock('node:fs/promises', async importOriginal => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return { ...original, writeFile: vi.fn(original.writeFile), rename: vi.fn(original.rename) };
});

const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
  vi.mocked(writeFile).mockClear();
  vi.mocked(rename).mockClear();
});

function snapshot(tick: number): PersistedGame {
  const { state } = fixture();
  state.simulationTick = tick;
  return {
    formatVersion: 2, gameId: 'test-campaign', gameVersion: 'test@1', worldHash: 'a'.repeat(64),
    savedAtEpochMs: 1_000 + tick, gameStartedAtEpochMs: 0,
    runtime: { version: 2, state, seats: [] },
  };
}

async function persistence(): Promise<GamePersistence> {
  const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-persistence-'));
  directories.push(directory);
  return new GamePersistence(path.join(directory, 'campaign.json'));
}

describe('atomic campaign persistence', () => {
  it('flushes complete contents before publishing the save and reports separate stage timings', async () => {
    const store = await persistence();
    const metrics = await store.save(snapshot(1));
    const contents = await readFile(store.filePath, 'utf8');
    expect(metrics.bytes).toBe(Buffer.byteLength(contents));
    expect(metrics.serializationMilliseconds).toBeGreaterThanOrEqual(0);
    expect(metrics.persistenceQueueWaitMilliseconds).toBeGreaterThanOrEqual(0);
    expect(metrics.writeMilliseconds).toBeGreaterThanOrEqual(0);
    expect(writeFile).toHaveBeenCalledWith(`${store.filePath}.tmp`, contents,
      expect.objectContaining({ flush: true, mode: 0o600 }));
    expect(rename).toHaveBeenCalledWith(`${store.filePath}.tmp`, store.filePath);
    expect((await store.load())?.runtime.state.simulationTick).toBe(1);
  });

  it.each(['temporary write', 'rename'] as const)('preserves the previous save when %s fails, reports failure and can retry', async stage => {
    const store = await persistence();
    await store.save(snapshot(1));
    const previous = await readFile(store.filePath, 'utf8');
    const failure = Object.assign(new Error('Injected disk failure'), { code: 'EIO' });
    if (stage === 'temporary write') {
      vi.mocked(writeFile).mockImplementationOnce(async target => {
        // Model a partial write: the temporary file exists but is not valid JSON.
        await real.writeFile(target, '{"partial":', 'utf8');
        throw failure;
      });
    } else {
      vi.mocked(rename).mockRejectedValueOnce(failure);
    }
    await expect(store.save(snapshot(2))).rejects.toBe(failure);
    await expect(store.flush()).rejects.toBe(failure);
    expect(await readFile(store.filePath, 'utf8')).toBe(previous);
    await expect(stat(`${store.filePath}.tmp`)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await store.load())?.runtime.state.simulationTick).toBe(1);

    await store.save(snapshot(3));
    await expect(store.flush()).resolves.toBeUndefined();
    expect((await store.load())?.runtime.state.simulationTick).toBe(3);
  });

  it('allows a queued newer save to succeed after the preceding rename fails', async () => {
    const store = await persistence();
    await store.save(snapshot(1));
    const failure = Object.assign(new Error('Injected rename failure'), { code: 'EIO' });
    vi.mocked(rename).mockRejectedValueOnce(failure);
    const older = store.save(snapshot(2));
    const newer = store.save(snapshot(3));
    await expect(older).rejects.toBe(failure);
    await newer;
    await store.flush();
    expect((await store.load())?.runtime.state.simulationTick).toBe(3);
  });

  it.each(['cycle', 'bigint'] as const)('reports a non-serializable %s snapshot through save and flush without touching the previous file', async kind => {
    const store = await persistence();
    await store.save(snapshot(1));
    const previous = await readFile(store.filePath, 'utf8');
    const invalid = snapshot(2);
    Object.assign(invalid, { unexpected: kind === 'cycle' ? invalid : 1n });
    const failure = store.save(invalid).catch(error => error);
    const error = await failure;
    expect(error).toBeInstanceOf(TypeError);
    await expect(store.flush()).rejects.toBe(error);
    expect(await readFile(store.filePath, 'utf8')).toBe(previous);
    expect(writeFile).toHaveBeenCalledTimes(1);
    await store.save(snapshot(3));
    await expect(store.flush()).resolves.toBeUndefined();
    expect((await store.load())?.runtime.state.simulationTick).toBe(3);
  });

  it('orders a serialization failure after a previously requested write', async () => {
    const store = await persistence();
    let release!: () => void;
    const stalled = new Promise<void>(resolve => { release = resolve; });
    vi.mocked(writeFile).mockImplementationOnce(async (...args) => { await stalled; await real.writeFile(...args); });
    const first = store.save(snapshot(1));
    const invalid = snapshot(2);
    Object.assign(invalid, { unexpected: invalid });
    const rejected = vi.fn();
    const second = store.save(invalid).catch(rejected);
    await vi.waitFor(() => expect(writeFile).toHaveBeenCalled());
    expect(rejected).not.toHaveBeenCalled();
    release();
    await first;
    await second;
    expect(rejected).toHaveBeenCalledOnce();
    await expect(store.flush()).rejects.toBe(rejected.mock.calls[0][0]);
    expect((await store.load())?.runtime.state.simulationTick).toBe(1);
  });
});
