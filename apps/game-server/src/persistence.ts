import { z } from 'zod';
import { parseGameState } from '@ironfronts/game-core';
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import type { GameRuntimeSnapshot } from './runtime';

const savedSeat = z.tuple([z.string().min(1), z.number().int().positive(), z.string().min(1).max(32).optional()]);

async function renameSnapshot(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      const locked = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
      if (process.platform !== 'win32' || !locked || attempt >= 8) throw error;
      // Keep the complete temporary snapshot while Windows releases the file.
      await delay(50 * (attempt + 1));
    }
  }
}

export interface PersistedGame {
  formatVersion: 2;
  gameId: string;
  gameVersion: string;
  worldHash: string;
  savedAtEpochMs: number;
  gameStartedAtEpochMs: number;
  commanderXpCampaignId?: string;
  runtime: GameRuntimeSnapshot;
}

export class SaveCompatibilityError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(`${message} The existing save has been preserved; restore a compatible build or explicitly back up and migrate/reset it.`, options);
    this.name = 'SaveCompatibilityError';
  }
}

export interface PersistenceMetrics {
  bytes: number;
  serializationMilliseconds: number;
  persistenceQueueWaitMilliseconds: number;
  writeMilliseconds: number;
}

/** Serialized queue plus same-directory rename keeps every JSON snapshot whole. */
export class GamePersistence {
  private queue: Promise<void> = Promise.resolve();
  private lastFailure?: { error: unknown };

  constructor(readonly filePath: string) {}

  async load(): Promise<PersistedGame | null> {
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8'));
      const versions = z.object({ formatVersion: z.number().int(), runtime: z.object({ version: z.number().int() }) }).safeParse(raw);
      if (!versions.success) throw new SaveCompatibilityError('The save has no supported version envelope.');
      if (versions.data.formatVersion !== 2 || versions.data.runtime.version !== 2) {
        throw new SaveCompatibilityError(`Unsupported save format/runtime versions ${versions.data.formatVersion}/${versions.data.runtime.version}; this build supports 2/2.`);
      }
      const envelope = z.object({ formatVersion: z.literal(2), gameId: z.string(), gameVersion: z.string(), worldHash: z.string(),
        savedAtEpochMs: z.number().finite(), gameStartedAtEpochMs: z.number().finite(), commanderXpCampaignId: z.uuid().optional(),
        runtime: z.object({ version: z.literal(2), state: z.unknown(), seats: z.array(savedSeat) }) }).parse(raw);
      return { ...envelope, runtime: { ...envelope.runtime, state: parseGameState(envelope.runtime.state, envelope.gameStartedAtEpochMs) } };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      if (error instanceof SaveCompatibilityError) throw error;
      throw new SaveCompatibilityError('The saved campaign could not be read or validated.', { cause: error });
    }
  }

  save(snapshot: PersistedGame): Promise<PersistenceMetrics> {
    const started = performance.now();
    let serialized = '';
    let serializationFailure: { error: unknown } | undefined;
    try { serialized = `${JSON.stringify(snapshot)}\n`; }
    catch (error) { serializationFailure = { error }; }
    const serializationMilliseconds = performance.now() - started;
    const queuedAt = performance.now();
    const operation = this.queue.then(async () => {
      // Failed captures participate in call order too: flush must not report a
      // successful final save when JSON encoding rejected that requested state.
      if (serializationFailure) throw serializationFailure.error;
      const writeStarted = performance.now();
      const directory = path.dirname(this.filePath);
      const temporaryPath = `${this.filePath}.tmp`;
      await mkdir(directory, { recursive: true });
      try {
        // Flush the complete file before atomically making it the current save.
        await writeFile(temporaryPath, serialized, { encoding: 'utf8', mode: 0o600, flush: true });
        await renameSnapshot(temporaryPath, this.filePath);
      } catch (error) {
        await unlink(temporaryPath).catch(() => undefined);
        throw error;
      }
      return { bytes: Buffer.byteLength(serialized), serializationMilliseconds,
        persistenceQueueWaitMilliseconds: writeStarted - queuedAt,
        writeMilliseconds: performance.now() - writeStarted };
    });
    this.queue = operation.then(() => { this.lastFailure = undefined; }, error => { this.lastFailure = { error }; });
    return operation;
  }

  async flush(): Promise<void> {
    await this.queue;
    if (this.lastFailure) throw this.lastFailure.error;
  }

  /** Preserve the original bytes before an explicitly approved identity migration. */
  async backupExisting(): Promise<string> {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = `${this.filePath}.migration-backup-${stamp}-${randomUUID()}`;
    await copyFile(this.filePath, backupPath, constants.COPYFILE_EXCL);
    return backupPath;
  }

  /** Explicit operator tooling only: startup never archives a save to reset it. */
  async archiveExisting(): Promise<string | null> {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const archivePath = `${this.filePath}.incompatible-backup-${stamp}`;
    try {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      await renameSnapshot(this.filePath, archivePath);
      return archivePath;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
}
