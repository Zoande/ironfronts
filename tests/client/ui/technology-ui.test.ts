import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const ui = readFileSync(path.join(root, 'src/ui/shell/technology-panel.ts'), 'utf8');
const css = readFileSync(path.join(root, 'src/ui/styles/game-ui.css'), 'utf8');

describe('technology tree presentation', () => {
  it('renders horizontal level tracks with two current-research slots and details', () => {
    expect(ui).toContain("el('div', 'ifg-tech__timeline')");
    expect(ui).toContain("el('div', 'ifg-tech__track')");
    expect(ui).toContain("el('div', 'ifg-tech__cell')");
    expect(ui).toContain('for (let slotIndex = 0; slotIndex < 2; slotIndex += 1)');
    expect(ui).toContain("el('section', 'ifg-tech__rail-section ifg-tech__details')");
    expect(ui).toContain('technologyLevelUnlockText(branch, candidate)');
    expect(ui).toContain('bindTooltip(node');
    expect(ui).toContain("for (const resource of ['funds', 'food', 'metal', 'oil'] as const)");
    expect(ui).toContain('state.technology.levelQuotes[selectedTechnology][selectedTechnologyLevel - 1]');
    expect(ui).toContain('const amount = quote.cost[resource]');
    expect(css).toMatch(/\.ifg-tech__track\s*\{[^}]*grid-template-columns:\s*repeat\(8/s);
    expect(css).toMatch(/\.ifg-tech__cell:not\(:first-child\)::before\s*\{[^}]*left: calc\(-50% \+ 34px\)/s);
    expect(css).toMatch(/\.ifg-tech__rail\s*\{[^}]*height: 100%;[^}]*overflow: hidden;/s);
  });

  it('shows level-aware clickable catalogue unlocks', () => {
    expect(ui).toContain('technologyUnlocks(selectedTechnology, selectedTechnologyLevel)');
    expect(ui).toContain("el('button', 'ifg-tech__unlock')");
    expect(ui).toContain('dossier.openUnit(unlock.id)');
    expect(ui).toContain('createRankInsignia(candidate');
    expect(css).toContain('.ifg-tech__unlock-grid');
    expect(css).toContain('.ifg-dossier__card');
  });

  it('enables militia, fleet and air lines while retaining future infantry', () => {
    expect(ui).toContain("id: 'militia', technology: 'militia'");
    expect(ui).toContain("id: 'submarines', technology: 'submarine'");
    expect(ui).toContain("id: 'transport-service', technology: 'navy'");
    expect(ui).toContain("unit('destroyer', 'Destroyer')");
    expect(ui).toContain("unit('submarine', 'Submarine')");
    expect(ui).toContain("id: 'commandos'");
    expect(ui).toContain("unit('light-fighter', 'Light Fighter')");
    expect(ui).toContain("unit('medium-bomber', 'Medium Bomber')");
    expect(ui).toContain("unit('heavy-bomber', 'Heavy Bomber')");
    expect(ui).toContain("unit('naval-bomber', 'Naval Bomber')");
    expect(ui).toMatch(/id: 'commandos'[^\n]*comingSoon: true/);
    expect(ui).not.toContain("id: 'resources'");
    expect(css).toContain('.ifg-tech__coming-soon');
    expect(ui).toContain("icon: 'unit-infantry'");
    for (const [family, branch] of [
      ['armored-car', 'armoredCar'], ['artillery', 'artillery'], ['light-tank', 'lightTank'],
      ['medium-tank', 'mediumTank'], ['heavy-tank', 'heavyTank'],
    ]) expect(ui).toContain(`id: '${family}', technology: '${branch}'`);
  });

  it('replaces Training with inactive experimental lines', () => {
    expect(ui).not.toContain("id: 'training'");
    expect(ui).toContain("id: 'experimental', label: 'Experimental'");
    for (const line of ['drone', 'nuclear']) {
      const row = ui.split('\n').find(row => row.includes(`id: '${line}'`));
      expect(row).toContain('comingSoon: true');
      expect(row).not.toContain('technology:');
    }
    expect(ui).toContain("el('div', 'ifg-tech__future-banner', 'Coming soon')");
  });

  it('uses the aircraft factory for training and ships the air and navy backdrops', () => {
    expect(ui).toContain('Training requires an Aircraft Factory.');
    for (const tab of ['airforce', 'navy']) {
      const backdrop = readFileSync(path.join(root, `src/ui/assets/technology/backdrop-${tab}.jpg`));
      expect(backdrop.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    }
  });
});
