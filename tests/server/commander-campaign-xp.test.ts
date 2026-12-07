import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { SimpleAuthStore } from '../../apps/auth-server/src/simple-auth-store';

it('retains existing account XP and credits only new saved progress across campaigns and restarts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ironfronts-campaign-xp-'));
  let store = new SimpleAuthStore(join(dir, 'accounts'), 60_000);
  try {
    const { account } = await store.auth.register({ username: 'CampaignXP', password: 'campaign-xp-test' });
    const { id } = account;
    store.grantCommanderProgress(id, { xp: 10, achievements: ['Service'] });
    store.syncCampaignXp('world', [[id, 75]]);
    store.syncCampaignXp('world', [[id, 75]]);
    store.syncCampaignXp('world', [[id, 50]]);
    expect(store.commanderProfile(id).xp).toBe(85);

    store.close();
    store = new SimpleAuthStore(join(dir, 'accounts'), 60_000);
    store.syncCampaignXp('world', [[id, 75]]);
    store.syncCampaignXp('europe', [[id, 12]]);
    store.syncCampaignXp('world', [[id, 90]]);
    expect(store.commanderProfile(id)).toMatchObject({
      level: 2, xp: 112, xpIntoLevel: 12, xpForNextLevel: 200, achievements: ['Service'],
    });
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
