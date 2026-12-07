import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GamePersistence, type PersistedGame } from '../../apps/game-server/src/persistence';
import { restoreCampaign } from '../../apps/game-server/src/campaign-restore';
import { GameRuntime } from '../../apps/game-server/src/runtime';
import { fixture } from '../helpers/simulation';

const directories: string[] = [];
async function setup() {
  const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-restore-'));
  directories.push(directory);
  const persistence = new GamePersistence(path.join(directory, 'game.json'));
  const snapshot: PersistedGame = {
    formatVersion: 2, gameId: 'world-at-war-2', gameVersion: 'world-at-war@4', worldHash: 'current-world',
    savedAtEpochMs: 1_000, gameStartedAtEpochMs: 1_000,
    runtime: new GameRuntime(fixture().world).snapshot(),
  };
  await persistence.save(snapshot);
  const original = await readFile(persistence.filePath, 'utf8');
  const createRuntime = vi.fn((runtime: PersistedGame['runtime'] | undefined) => ({ runtime }));
  const options = { persistence, gameId: snapshot.gameId, gameVersion: snapshot.gameVersion,
    worldHash: snapshot.worldHash, legacyWorldHashes: [{ gameVersion: snapshot.gameVersion, hash: 'previous-world' }],
    allowLegacyWorldHash: false, createRuntime };
  return { directory, persistence, snapshot, original, createRuntime, options };
}
afterEach(async () => { await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true }))); });

describe('conservative campaign restore', () => {
  it('restores a current save without archiving it', async () => {
    const h = await setup();
    const restored = await restoreCampaign(h.options);
    expect(restored.persisted?.gameId).toBe(h.snapshot.gameId);
    expect(restored.migratedWorldHash).toBe(false);
    expect(h.createRuntime).toHaveBeenCalledTimes(1);
    expect(await readFile(h.persistence.filePath, 'utf8')).toBe(h.original);
    expect(await readdir(h.directory)).toEqual(['game.json']);
  });

  it('keeps the save and stops when runtime restoration unexpectedly fails', async () => {
    const h = await setup();
    h.createRuntime.mockImplementation(() => { throw new Error('Current-state invariant failed.'); });
    await expect(restoreCampaign(h.options)).rejects.toThrow(/failed runtime restoration.*preserved/);
    expect(h.createRuntime).toHaveBeenCalledTimes(1);
    expect(h.createRuntime.mock.calls[0][0]).toBeDefined();
    expect(await readFile(h.persistence.filePath, 'utf8')).toBe(h.original);
    expect(await readdir(h.directory)).toEqual(['game.json']);
  });

  it.each([[1, 1], [2, 1], [3, 2]])('recognizes unsupported envelope/runtime versions %s/%s before current-state parsing', async (formatVersion, version) => {
    const h = await setup();
    const bytes = JSON.stringify({ formatVersion, runtime: { version } });
    await writeFile(h.persistence.filePath, bytes);
    await expect(restoreCampaign(h.options)).rejects.toThrow(/Unsupported save format\/runtime versions/);
    expect(h.createRuntime).not.toHaveBeenCalled();
    expect(await readFile(h.persistence.filePath, 'utf8')).toBe(bytes);
  });

  it('preserves malformed current saves and rejects unrecognized world changes even with the legacy opt-in', async () => {
    const h = await setup();
    await writeFile(h.persistence.filePath, '{invalid json');
    await expect(restoreCampaign(h.options)).rejects.toThrow(/could not be read or validated.*preserved/);
    expect(await readFile(h.persistence.filePath, 'utf8')).toBe('{invalid json');
    await h.persistence.save({ ...h.snapshot, worldHash: 'different-world' });
    await expect(restoreCampaign({ ...h.options, allowLegacyWorldHash: true })).rejects.toThrow(/does not match/);
    expect(h.createRuntime).not.toHaveBeenCalled();
    expect((await h.persistence.load())?.worldHash).toBe('different-world');
  });

  it('requires explicit legacy opt-in and preserves a byte-for-byte backup before migration', async () => {
    const h = await setup();
    await h.persistence.save({ ...h.snapshot, worldHash: 'previous-world' });
    const before = await readFile(h.persistence.filePath, 'utf8');
    await expect(restoreCampaign(h.options)).rejects.toThrow(/GAME_ALLOW_LEGACY_WORLD_HASH=true/);
    expect(await readdir(h.directory)).toEqual(['game.json']);
    const restored = await restoreCampaign({ ...h.options, allowLegacyWorldHash: true });
    expect(restored.migratedWorldHash).toBe(true);
    const backup = restored.migrationBackupPath!;
    expect(backup).toContain('.migration-backup-');
    expect(await readFile(backup, 'utf8')).toBe(before);
    await h.persistence.save({ ...restored.persisted!, worldHash: h.options.worldHash });
    expect((await h.persistence.load())?.worldHash).toBe(h.options.worldHash);
    expect(await readFile(backup, 'utf8')).toBe(before);
  });
});
