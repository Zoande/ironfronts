import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createAuth, type Auth } from '@elitedevs-org/auth';
import { createNodeCrypto } from '@elitedevs-org/auth/node';
import { createSqliteAuthStore, readLegacyBase64urlAccounts } from '@elitedevs-org/auth/sqlite';
import { type CommanderProfile, commanderProfileFromXp } from '@ironfronts/protocol';

export class AuthStore {
  private readonly database: DatabaseSync;
  private readonly storage: ReturnType<typeof createSqliteAuthStore>;
  private readonly crypto = createNodeCrypto();
  readonly auth: Auth;

  constructor(legacyPath = ':memory:', sessionTtlMs = 86_400_000, now = Date.now) {
    const databasePath = legacyPath === ':memory:' ? legacyPath : legacyPath + '.eliteauth';
    this.database = new DatabaseSync(databasePath);
    try {
      this.database.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
      if (databasePath !== ':memory:') this.database.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
      this.storage = createSqliteAuthStore(this.database, { applicationId: 'ironfronts', initialize: true });
      this.database.exec(`
        CREATE TABLE IF NOT EXISTS commander_profiles (
          account_id TEXT PRIMARY KEY REFERENCES eliteauth_accounts(id) ON DELETE CASCADE,
          xp INTEGER NOT NULL DEFAULT 0,
          achievements TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        ) STRICT;
      `);
      if (legacyPath !== ':memory:' && !this.storage.hasAccountImport('ironfronts-v1') && existsSync(legacyPath)) {
        const source = new DatabaseSync(legacyPath, { readOnly: true });
        try {
          source.exec('BEGIN');
          const accounts = readLegacyBase64urlAccounts(source);
          const hasProfiles = source.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='commander_profiles'").get();
          const rows = hasProfiles
            ? source.prepare('SELECT account_id, xp, achievements, created_at, updated_at FROM commander_profiles').all() : [];
          this.storage.importAccounts('ironfronts-v1', accounts, (db) => {
            const copy = db.prepare('INSERT INTO commander_profiles VALUES (?, ?, ?, ?, ?)');
            for (const { account_id, xp, achievements, created_at, updated_at } of rows) {
              if (typeof account_id !== 'string' || typeof xp !== 'number' || typeof achievements !== 'string' ||
                  typeof created_at !== 'number' || typeof updated_at !== 'number') {
                throw new Error('Unsupported legacy Ironfronts commander profile');
              }
              copy.run(account_id, xp, achievements, created_at, updated_at);
            }
            return undefined;
          });
        } finally {
          source.close();
        }
      }
      this.auth = createAuth({
        store: this.storage,
        crypto: this.crypto,
        now,
        options: {
          password: { numberOrSymbol: false },
          username: {
            normalize: (username) => username.toLocaleLowerCase('en-US'),
            validate: (username) => /^[\p{L}\p{N}_ .-]+$/u.test(username),
          },
          session: {
            mode: 'fixed', initialLifetimeMs: sessionTtlMs, absoluteLifetimeMs: sessionTtlMs,
          },
        },
      });
    } catch (error) {
      this.database.close();
      throw error;
    }
  }

  async accountUsernames(accountIds: readonly string[]): Promise<Array<{ accountId: string; username: string }>> {
    const accounts = await Promise.all(accountIds.map((id) => this.storage.findAccountById(id)));
    return accounts.flatMap((account) => account ? [{ accountId: account.id, username: account.username }] : []);
  }

  /**
   * Commander progression for an account, creating the default row
   * (`level 1, 0 XP, no commendations`) on first access. `level` is derived
   * from stored `xp`, never persisted separately.
   */
  commanderProfile(accountId: string): CommanderProfile {
    const row = this.database
      .prepare('SELECT xp, achievements FROM commander_profiles WHERE account_id = ?')
      .get(accountId) as { xp: number; achievements: string } | undefined;
    if (!row) {
      const now = Date.now();
      this.database.prepare(`
        INSERT INTO commander_profiles (account_id, xp, achievements, created_at, updated_at)
        VALUES (?, 0, '[]', ?, ?)
        ON CONFLICT(account_id) DO NOTHING
      `).run(accountId, now, now);
      return commanderProfileFromXp(0, []);
    }
    let achievements: string[] = [];
    try {
      const parsed = JSON.parse(row.achievements) as unknown;
      if (Array.isArray(parsed)) achievements = parsed.filter((entry): entry is string => typeof entry === 'string');
    } catch { /* corrupt row — treat as no commendations */ }
    return commanderProfileFromXp(row.xp, achievements);
  }

  /**
   * Award XP and/or achievements. No gameplay path calls this yet; it is the
   * server-authoritative entry point for when XP is designed. Returns the
   * updated profile.
   */
  grantCommanderProgress(
    accountId: string,
    { xp = 0, achievements = [] }: { xp?: number; achievements?: string[] },
  ): CommanderProfile {
    this.commanderProfile(accountId); // ensure a row exists
    const current = this.database
      .prepare('SELECT xp, achievements FROM commander_profiles WHERE account_id = ?')
      .get(accountId) as { xp: number; achievements: string };
    const merged = new Set<string>();
    try {
      for (const entry of JSON.parse(current.achievements) as unknown[]) {
        if (typeof entry === 'string') merged.add(entry);
      }
    } catch { /* ignore corrupt row */ }
    for (const entry of achievements) merged.add(entry);
    const nextXp = Math.max(0, current.xp + Math.max(0, Math.floor(xp)));
    this.database.prepare(`
      UPDATE commander_profiles SET xp = ?, achievements = ?, updated_at = ? WHERE account_id = ?
    `).run(nextXp, JSON.stringify([...merged]), Date.now(), accountId);
    return commanderProfileFromXp(nextXp, [...merged]);
  }

  /** Called only from server startup, never public registration. */
  async ensureAdminAccount(password: string): Promise<void> {
    if (password.length < 8 || password.length > 256) {
      throw new Error('Admin password must be 8–256 characters.');
    }
    const observed = await this.storage.findAccount('admin');
    if (!observed) {
      const created = await this.auth.register({ username: 'admin', password });
      await this.auth.logout(created.token);
      return;
    }
    if (await this.crypto.verifyPassword(password, observed.credential)) return;
    const replacement = await this.crypto.hashPassword(password);
    if (await this.storage.changeCredential(observed, replacement, Date.now) !== true) {
      throw new Error('Admin account changed during startup');
    }
  }

  close(): void { this.database.close(); }
}
