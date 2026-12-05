import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();

describe('lightweight lobby startup', () => {
  it('keeps the world and loading scene dormant before launch', () => {
    const html = readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(html).toMatch(/<canvas id="world"[^>]*\shidden>/);
    expect(html).toMatch(/<section id="loading"[^>]*\shidden>/);
  });

  it('loads the renderer only after the player launches an operation', () => {
    const main = readFileSync(path.join(root, 'src/app/campaign.ts'), 'utf8');
    // The renderer module graph is still loaded lazily, only once the player
    // commits to an operation (now wrapped in a launch-timeout guard).
    expect(main).toContain("import('../renderer')");
    expect(main).not.toMatch(/import\s+\{\s*WorldRenderer[,}]/);
  });

  it('cannot let optional opening music block Continue or a new deployment', () => {
    const main = readFileSync(path.join(root, 'src/app/campaign.ts'), 'utf8');
    // A new operation registers (join) only when no country is assigned yet; a
    // Continue skips straight to the renderer. Either way the join call is
    // time-bounded so it can never hang the launch.
    const launcher = readFileSync(path.join(root, 'src/app/campaign-launcher.ts'), 'utf8');
    const start = launcher.indexOf('async function run(');
    expect(start).toBeGreaterThanOrEqual(0);
    const launch = launcher.slice(start, launcher.indexOf('loading.retry', start));
    expect(launch).toMatch(/if \(lobby\.assignedCountryId === null\)[\s\S]*await attempt\.waitFor\(joinGame\(lobby\.gameId, countryId\)[\s\S]*lobby\.assignedCountryId = countryId;/);
    expect(launcher).toContain("void music.setState('opening').catch");
    expect(main).not.toContain("await music.setState('opening')");
  });

  it('restores authoritative territorial ownership before the first continued frame', () => {
    const bootstrap = readFileSync(path.join(root, 'src/app/session-presentation.ts'), 'utf8');
    expect(bootstrap).toContain('const provincePatches = createProvinceOwnerPatchCollector();');
    expect(bootstrap).toMatch(/syncProvinceOwners\(\);[\s\S]*renderer\.setPlayerCountryByName/);
    expect(bootstrap).toContain('renderer.setProvinceOwners(changes)');
  });

  it('targets retreat on ordinary map ground instead of graph-exit circles', () => {
    const main = readFileSync(path.join(root, 'src/app/selection.ts'), 'utf8');
    const retreat = main.slice(main.indexOf("if (targetingMode === 'retreat'"), main.indexOf('// 1b.', main.indexOf("if (targetingMode === 'retreat'")));
    expect(retreat).toContain('renderer.groundPointAt(clientX, clientY)');
    expect(retreat).toContain('session.orderRetreat(selectedArmyId, ground[0], ground[1])');
    expect(main).not.toContain("army.status === 'engaged' && targetingMode === 'retreat'");
  });

  it('syncs authoritative wars into the diplomacy renderer after every replica change', () => {
    const main = readFileSync(path.join(root, 'src/app/session-presentation.ts'), 'utf8');
    expect(main).toContain('renderer.setDiplomaticRelations(session.state.relations)');
    expect(main).toContain("session.addEventListener('change', syncDiplomaticRelations, attemptListener)");
    expect(main).toContain("session.addEventListener('war-confirmation'");
  });

  it('keeps army commands click-only so navigation keys cannot issue orders', () => {
    const main = readFileSync(path.join(root, 'src/app/selection.ts'), 'utf8');
    const start = main.indexOf('function onKey(event: KeyboardEvent)');
    const handler = main.slice(start, main.indexOf('  return {', start));
    expect(handler).toContain("event.key === 'Escape'");
    expect(handler).not.toContain('orderStop');
    expect(handler).not.toContain("event.key === 's'");
  });

  it('does not use a media-element preload for lobby music warming', () => {
    const audio = readFileSync(path.join(root, 'src/audio/engine/audio-manager.ts'), 'utf8');
    const start = audio.indexOf('prepareMusic(url: string)');
    const end = audio.indexOf('async playUiCue', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const prepareMusic = audio.slice(start, end);
    expect(prepareMusic).toContain("fetch(url, { cache: 'force-cache' })");
    expect(prepareMusic).not.toContain('new Audio()');
  });
});
