import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import type { SessionAuthority } from '../../server/simple-game-auth';
import { CommanderProfiles } from './commander-profiles';

const derive = promisify(scrypt);
const usernameKey = (username: string) => username.trim().toLocaleLowerCase('en-US');
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
type Credentials = { username: string; password: string };
type Principal = { id: string; username: string };
type Account = Principal & { salt: string; password_hash: string };

export class RegistrationError extends Error {
  constructor(readonly code: 'username_taken' | 'invalid_username' | 'invalid_password') {
    super(code);
  }
}

export function readSessionCookie(header: string | undefined, name: string): string | undefined {
  for (const cookie of header?.split(';') ?? []) {
    const prefix = name + '=';
    const value = cookie.trim();
    if (value.startsWith(prefix)) {
      const token = value.slice(prefix.length);
      return /^[\w-]{43}$/.test(token) ? token : undefined;
    }
  }
}

export function createRateLimiter({ limit, windowMs }: { limit: number; windowMs: number }) {
  const windows = new Map<string, { count: number; expiresAt: number }>();
  let nextPrune = 0;
  return (key: string, now: number): number => {
    if (now >= nextPrune) {
      for (const [peer, window] of windows) if (window.expiresAt <= now) windows.delete(peer);
      nextPrune = now + windowMs;
    }
    const current = windows.get(key);
    if (!current || current.expiresAt <= now) {
      windows.set(key, { count: 1, expiresAt: now + windowMs });
      return 0;
    }
    if (current.count >= limit) return Math.ceil((current.expiresAt - now) / 1000);
    current.count++;
    return 0;
  };
}

export class SimpleAuthStore extends CommanderProfiles {
  constructor(basePath: string, private readonly ttlMs: number, private readonly now = Date.now) {
    super(new DatabaseSync(basePath === ':memory:' ? basePath : basePath + '.simpleauth'));
    try {
      this.database.exec(`
        PRAGMA foreign_keys=ON;
        PRAGMA busy_timeout=5000;
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS accounts (
          id TEXT PRIMARY KEY, username TEXT NOT NULL, username_key TEXT UNIQUE NOT NULL,
          salt TEXT NOT NULL, password_hash TEXT NOT NULL
        ) STRICT;
        CREATE TABLE IF NOT EXISTS sessions (
          id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, expires_at INTEGER NOT NULL,
          account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
        ) STRICT;
        CREATE TABLE IF NOT EXISTS commander_profiles (
          account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
          xp INTEGER NOT NULL DEFAULT 0, achievements TEXT NOT NULL DEFAULT '[]',
          created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
        ) STRICT;
      `);
    } catch (error) {
      this.close();
      throw error;
    }
  }

  private account(username: string): Account | undefined {
    return this.database.prepare('SELECT * FROM accounts WHERE username_key = ?')
      .get(usernameKey(username)) as Account | undefined;
  }

  private issue(account: Principal) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = this.now() + this.ttlMs;
    const authority: SessionAuthority = { accountId: account.id, sessionId: randomUUID(), accountVersion: 1 };
    this.database.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)')
      .run(authority.sessionId, tokenHash(token), expiresAt, account.id);
    return { token, expiresAt, account: { id: account.id, username: account.username }, authority };
  }

  private async createAccount({ username, password }: Credentials): Promise<Principal> {
    username = username.trim();
    if (username.length < 3 || username.length > 32 || !/^[\p{L}\p{N}_ .-]+$/u.test(username)) {
      throw new RegistrationError('invalid_username');
    }
    if (password.length < 8 || password.length > 256) throw new RegistrationError('invalid_password');
    const id = randomUUID();
    const salt = randomBytes(16).toString('hex');
    const hash = (await derive(password, salt, 64) as Buffer).toString('hex');
    const inserted = this.database.prepare(`
      INSERT INTO accounts VALUES (?, ?, ?, ?, ?) ON CONFLICT(username_key) DO NOTHING
    `).run(id, username, usernameKey(username), salt, hash);
    if (!inserted.changes) throw new RegistrationError('username_taken');
    return { id, username };
  }

  readonly auth = {
    register: async (input: Credentials) => this.issue(await this.createAccount(input)),
    login: async ({ username, password }: Credentials) => {
      const observed = this.account(username);
      const hash = await derive(password, observed?.salt ?? 'ironfronts-simpleauth-unused', 64) as Buffer;
      if (!observed || !timingSafeEqual(hash, Buffer.from(observed.password_hash, 'hex'))) return null;
      if (this.account(username)?.password_hash !== observed.password_hash) return null;
      return this.issue(observed);
    },
    session: async (token: string) => {
      const row = this.database.prepare(`
        SELECT a.id, a.username, s.id AS session_id, s.expires_at
        FROM sessions s JOIN accounts a ON s.account_id = a.id
        WHERE s.token_hash = ? AND s.expires_at > ?
      `).get(tokenHash(token), this.now()) as
        { id: string; username: string; session_id: string; expires_at: number } | undefined;
      if (!row) return null;
      return {
        account: { id: row.id, username: row.username },
        authority: { accountId: row.id, sessionId: row.session_id, accountVersion: 1 as const },
        expiresAt: row.expires_at,
      };
    },
    logout: async (token: string) => {
      this.database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
    },
    cleanup: async () => {
      this.database.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(this.now());
    },
    isGameSessionActive: (session: { accountId: string; sessionId: string; accountVersion: number }) =>
      session.accountVersion === 1 && !!this.database.prepare(
        'SELECT 1 FROM sessions WHERE id = ? AND account_id = ? AND expires_at > ?',
      ).get(session.sessionId, session.accountId, this.now()),
  };

  async accountUsernames(accountIds: readonly string[]): Promise<Array<{ accountId: string; username: string }>> {
    const lookup = this.database.prepare('SELECT username FROM accounts WHERE id = ?');
    return accountIds.flatMap((accountId) => {
      const row = lookup.get(accountId) as { username: string } | undefined;
      return row ? [{ accountId, username: row.username }] : [];
    });
  }

  async ensureAdminAccount(password: string): Promise<void> {
    if (password.length < 8 || password.length > 256) throw new Error('Admin password must be 8–256 characters.');
    const observed = this.account('admin');
    if (!observed) {
      await this.createAccount({ username: 'admin', password });
      return;
    }
    const existing = await derive(password, observed.salt, 64) as Buffer;
    if (timingSafeEqual(existing, Buffer.from(observed.password_hash, 'hex'))) return;
    const salt = randomBytes(16).toString('hex');
    const hash = (await derive(password, salt, 64) as Buffer).toString('hex');
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const result = this.database.prepare('UPDATE accounts SET salt = ?, password_hash = ? WHERE id = ? AND password_hash = ?')
        .run(salt, hash, observed.id, observed.password_hash);
      if (!result.changes) throw new Error('Admin account changed during startup');
      this.database.prepare('DELETE FROM sessions WHERE account_id = ?').run(observed.id);
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }
}
