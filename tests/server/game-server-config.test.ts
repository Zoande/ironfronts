import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const originalDiagnosticsPath = process.env.DIAGNOSTICS_PATH;

afterEach(() => {
  if (originalDiagnosticsPath === undefined) delete process.env.DIAGNOSTICS_PATH;
  else process.env.DIAGNOSTICS_PATH = originalDiagnosticsPath;
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('game server diagnostics configuration', () => {
  it('disables file diagnostics when DIAGNOSTICS_PATH is absent or blank', async () => {
    delete process.env.DIAGNOSTICS_PATH;
    vi.resetModules();
    expect((await import('../../apps/game-server/src/config')).config.diagnosticsPath).toBeUndefined();

    process.env.DIAGNOSTICS_PATH = '   ';
    vi.resetModules();
    expect((await import('../../apps/game-server/src/config')).config.diagnosticsPath).toBeUndefined();
  });

  it('enables the signed admin gate without requiring a second inspector password', async () => {
    vi.stubEnv('IRONFRONTS_DEBUG_CONTROLS_ENABLED', 'true');
    vi.stubEnv('IRONFRONTS_DEBUG_PASSWORD', undefined);
    vi.resetModules();
    const { config } = await import('../../apps/game-server/src/config');
    expect(config.debugControlsEnabled).toBe(true);
    expect(config.debugPassword).toBe('');
  });

  it('resolves an explicitly configured diagnostics destination', async () => {
    process.env.DIAGNOSTICS_PATH = 'data/local-diagnostics.jsonl';
    vi.resetModules();
    expect((await import('../../apps/game-server/src/config')).config.diagnosticsPath)
      .toBe(path.resolve(process.cwd(), 'data/local-diagnostics.jsonl'));
  });
});

describe('campaign speed configuration', () => {
  it.each([undefined, 'europe'])('uses the default speed tracks for map profile %s', async (mapKind) => {
    vi.stubEnv('MAP_KIND', mapKind);
    vi.stubEnv('IRONFRONTS_DEBUG_CONTROLS_ENABLED', 'false');
    vi.stubEnv('IRONFRONTS_DEV_SIM_SPEED', '4');
    const { config } = await import('../../apps/game-server/src/config');
    expect(config.simulationSpeed).toBe(1);
    expect(config.simulationSpeeds).toEqual({ movement: 30, training: 2, construction: 7, combat: 6, research: 1, resources: 3 });
  });

  it('allows an explicit speed override on debug deployments', async () => {
    vi.stubEnv('IRONFRONTS_DEBUG_CONTROLS_ENABLED', 'true');
    vi.stubEnv('IRONFRONTS_DEV_SIM_SPEED', '4');
    const { config } = await import('../../apps/game-server/src/config');
    expect(config.simulationSpeed).toBe(4);
    expect(Object.values(config.simulationSpeeds)).toEqual(Array(6).fill(4));
  });
});
