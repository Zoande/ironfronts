import { randomBytes, scryptSync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AuthStore } from '../../apps/auth-server/src/auth-store';

describe('EliteAuth-backed Ironfronts accounts', () => {
  it('keeps identity case-insensitive, rejects duplicates, and validates the password', async () => {
    const store = new AuthStore();
    try {
      const account = await store.auth.register({ username: 'FieldMarshal', password: 'correct horse battery' });
      expect(await store.accountUsernames([account.account.id, 'missing-account'])).toEqual([
        { accountId: account.account.id, username: 'FieldMarshal' },
      ]);
      expect(Object.keys(account.account).sort()).toEqual(['id', 'username']);
      await expect(store.auth.register({ username: 'fieldmarshal', password: 'another password' }))
        .rejects.toMatchObject({ code: 'username_taken' });
      expect((await store.auth.login({ username: 'FIELDMARSHAL', password: 'correct horse battery' }))?.account.id)
        .toBe(account.account.id);
      expect(await store.auth.login({ username: 'FieldMarshal', password: 'wrong password' })).toBeNull();
    } finally { store.close(); }
  });

  it('keeps the configured fixed session lifetime, logout and account revocation', async () => {
    let now = 1000;
    const store = new AuthStore(':memory:', 10_000, () => now);
    try {
      const account = await store.auth.register({ username: 'Commander', password: 'eight-letters' });
      expect(account.expiresAt).toBe(11_000);
      now = 10_000;
      expect((await store.auth.session(account.token))?.expiresAt).toBe(11_000);
      now = 11_000;
      expect(await store.auth.validateSession(account.token)).toBeNull();
      const active = await store.auth.login({ username: 'Commander', password: 'eight-letters' });
      expect(active).not.toBeNull();
      await store.auth.logout(active!.token);
      expect(await store.auth.validateSession(active!.token)).toBeNull();
    } finally { store.close(); }
  });

  it('allows only one winner in a case-insensitive registration race', async () => {
    const store = new AuthStore();
    try {
      const outcomes = await Promise.allSettled([
        store.auth.register({ username: 'RaceUser', password: 'first-password' }),
        store.auth.register({ username: 'raceuser', password: 'second-password' }),
      ]);
      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    } finally { store.close(); }
  });

  it('provisions admin, preserves identity and progress, and revokes sessions only when its password changes', async () => {
    const store = new AuthStore();
    try {
      await store.ensureAdminAccount('first-admin-password');
      const original = await store.auth.login({ username: 'admin', password: 'first-admin-password' });
      expect(original).not.toBeNull();
      const id = original!.account.id;
      store.grantCommanderProgress(id, { xp: 100 });

      await store.ensureAdminAccount('first-admin-password');
      expect((await store.auth.validateSession(original!.token))?.id).toBe(id);

      await store.ensureAdminAccount('replacement-admin-password');
      expect(await store.auth.login({ username: 'admin', password: 'first-admin-password' })).toBeNull();
      expect((await store.auth.login({ username: 'ADMIN', password: 'replacement-admin-password' }))?.account.id).toBe(id);
      expect(store.commanderProfile(id).xp).toBe(100);
      expect(await store.auth.validateSession(original!.token)).toBeNull();
    } finally { store.close(); }
  });

  it('imports a legacy credential and commander row together and preserves the new session after reopen', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-auth-'));
    const file = path.join(directory, 'auth.sqlite');
    const accountId = 'a120ecea-a457-4865-a748-19bf9b6b058e';
    const password = 'synthetic-legacy-password';
    const salt = randomBytes(16).toString('base64url');
    const old = new DatabaseSync(file);
    old.exec('CREATE TABLE accounts(id TEXT PRIMARY KEY, username TEXT, normalized_username TEXT, password_hash TEXT, password_salt TEXT); CREATE TABLE commander_profiles(account_id TEXT PRIMARY KEY, xp INTEGER, achievements TEXT, created_at INTEGER, updated_at INTEGER)');
    old.prepare('INSERT INTO accounts VALUES (?,?,?,?,?)').run(accountId, 'Legacy Fixture', 'legacy fixture', scryptSync(password, salt, 64).toString('base64url'), salt);
    old.prepare('INSERT INTO commander_profiles VALUES (?,?,?,?,?)').run(accountId, 425, '["synthetic-medal"]', 100, 200);
    old.close();
    try {
      const first = new AuthStore(file);
      const result = await first.auth.login({ username: 'LEGACY FIXTURE', password });
      expect(result?.account).toEqual({ id: accountId, username: 'Legacy Fixture' });
      expect(first.commanderProfile(accountId)).toMatchObject({ xp: 425, achievements: ['synthetic-medal'] });
      first.close();

      const restored = new AuthStore(file);
      expect((await restored.auth.validateSession(result!.token))?.id).toBe(accountId);
      expect(restored.commanderProfile(accountId).xp).toBe(425);
      restored.close();
      const prior = new DatabaseSync(file, { readOnly: true });
      try { expect(prior.prepare('SELECT xp FROM commander_profiles').get()?.xp).toBe(425); }
      finally { prior.close(); }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
