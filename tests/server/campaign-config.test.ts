import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const hash = 'a'.repeat(64);

async function campaignConfig(theater: string, mode?: string, override?: string) {
  vi.stubEnv('MAP_KIND', theater);
  vi.stubEnv('IRONFRONTS_MAPS', mode);
  vi.stubEnv('WORLD_DIRECTORY', undefined);
  vi.stubEnv('WORLD_PUBLIC_URL', undefined);
  vi.stubEnv('CLIENT_ORIGIN', 'https://review.example');
  vi.stubEnv('DATA_DIRECTORY', 'test-data');
  vi.stubEnv('GAME_DATA_PATH', override);
  vi.resetModules();
  return import('../../apps/game-server/src/config');
}

afterEach(() => vi.unstubAllEnvs());

describe('campaign package configuration', () => {
  it.each(['world', 'europe'])('pairs the installed %s assets with a map-specific save', async theater => {
    const { config, campaignSavePath } = await campaignConfig(theater);
    expect(config.worldDirectory).toBe(path.resolve('.mapmaker/campaigns', theater));
    expect(config.worldPublicUrl).toBe(`https://review.example/${theater}`);
    expect(campaignSavePath({ authoredMovement: true, hash })).toBe(path.resolve('test-data', `game-${theater}-${hash}.json`));
  });

  it.each([['world', 'game.json'], ['europe', 'game-europe.json']])('can open the legacy %s assets and saves', async (theater, file) => {
    const { config, campaignSavePath } = await campaignConfig(theater, 'legacy');
    expect(config.worldDirectory).toBe(path.resolve('public', theater));
    expect(campaignSavePath({ hash })).toBe(path.resolve('test-data', file));
  });

  it('uses the operator’s explicit save path', async () => {
    const { campaignSavePath } = await campaignConfig('world', undefined, 'review/save.json');
    expect(campaignSavePath({ authoredMovement: true, hash })).toBe(path.resolve('review/save.json'));
  });
});
