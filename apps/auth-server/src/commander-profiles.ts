import type { DatabaseSync } from 'node:sqlite';
import { type CommanderProfile, commanderProfileFromXp } from '@ironfronts/protocol';

export class CommanderProfiles {
  constructor(protected readonly database: DatabaseSync) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS commander_campaign_xp (
        account_id TEXT NOT NULL REFERENCES commander_profiles(account_id) ON DELETE CASCADE,
        campaign_id TEXT NOT NULL,
        xp INTEGER NOT NULL,
        PRIMARY KEY (account_id, campaign_id)
      ) STRICT
    `);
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

  /** Credit only the difference from the last saved total for each campaign. */
  syncCampaignXp(campaignId: string, totals: ReadonlyArray<readonly [accountId: string, xp: number]>): void {
    const previous = this.database.prepare('SELECT xp FROM commander_campaign_xp WHERE account_id = ? AND campaign_id = ?');
    const save = this.database.prepare(`
      INSERT INTO commander_campaign_xp (account_id, campaign_id, xp) VALUES (?, ?, ?)
      ON CONFLICT(account_id, campaign_id) DO UPDATE SET xp = excluded.xp
    `);
    const credit = this.database.prepare('UPDATE commander_profiles SET xp = xp + ?, updated_at = ? WHERE account_id = ?');
    this.database.exec('BEGIN IMMEDIATE');
    try {
      for (const [accountId, xp] of totals) {
        const credited = (previous.get(accountId, campaignId) as { xp: number } | undefined)?.xp ?? 0;
        if (xp <= credited) continue;
        this.commanderProfile(accountId);
        save.run(accountId, campaignId, xp);
        credit.run(xp - credited, Date.now(), accountId);
      }
      this.database.exec('COMMIT');
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  /** Award account-level XP and/or achievements outside campaign synchronization. */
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

  close(): void { this.database.close(); }
}
