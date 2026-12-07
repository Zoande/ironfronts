import { GamePersistence, SaveCompatibilityError, type PersistedGame } from './persistence';

interface RestoreOptions<T> {
  persistence: GamePersistence;
  gameId: string;
  gameVersion: string;
  worldHash: string;
  legacyWorldHashes: ReadonlyArray<{ gameVersion: string; hash: string }>;
  allowLegacyWorldHash: boolean;
  createRuntime(snapshot: PersistedGame['runtime'] | undefined): T;
}

/** Compatibility failures are deployment errors, never permission to erase a campaign. */
export async function restoreCampaign<T>(options: RestoreOptions<T>): Promise<{
  runtime: T; persisted: PersistedGame | null; migratedWorldHash: boolean; migrationBackupPath?: string;
}> {
  const persisted = await options.persistence.load();
  if (!persisted) return { runtime: options.createRuntime(undefined), persisted: null, migratedWorldHash: false };
  if (persisted.gameId !== options.gameId) throw new SaveCompatibilityError('The saved campaign belongs to a different game.');
  const current = persisted.gameVersion === options.gameVersion && persisted.worldHash === options.worldHash;
  const recognizedLegacy = options.legacyWorldHashes.some((entry) =>
    entry.gameVersion === persisted.gameVersion && entry.hash === persisted.worldHash);
  if (!current && (!recognizedLegacy || !options.allowLegacyWorldHash)) {
    throw new SaveCompatibilityError(recognizedLegacy
      ? 'This save predates complete world identity checks. Verify the deployed adjacency artifact, then set GAME_ALLOW_LEGACY_WORLD_HASH=true for an explicit backed-up migration.'
      : 'The saved campaign does not match the deployed game version and world package.');
  }
  let runtime: T;
  try { runtime = options.createRuntime(persisted.runtime); }
  catch (cause) {
    throw new SaveCompatibilityError('The saved campaign failed runtime restoration. No new campaign was created.', { cause });
  }
  const migrationBackupPath = current ? undefined : await options.persistence.backupExisting();
  return { runtime, persisted, migratedWorldHash: !current, migrationBackupPath };
}
