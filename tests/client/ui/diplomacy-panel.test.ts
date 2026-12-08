import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareDiplomacyCountries,
  diplomacyContactBlock,
  diplomacyRelationLabel,
} from '../../../src/ui/diplomacy-panel';
import type { DiplomacyCountryView } from '../../../src/ui/ui-state';

const root = process.cwd();
const panel = readFileSync(path.join(root, 'src/ui/diplomacy-panel.ts'), 'utf8');
const treaty = readFileSync(path.join(root, 'src/ui/treaty-dialog.ts'), 'utf8');
const gameUi = readFileSync(path.join(root, 'src/ui/shell/game-ui.ts'), 'utf8');
const commandDock = readFileSync(path.join(root, 'src/ui/shell/command-dock.ts'), 'utf8');
const main = readFileSync(path.join(root, 'src/app/diplomacy-presentation.ts'), 'utf8');
const css = readFileSync(path.join(root, 'src/ui/styles/game-ui.css'), 'utf8');
const viteConfig = readFileSync(path.join(root, 'vite.config.ts'), 'utf8');

function country(overrides: Partial<DiplomacyCountryView> = {}): DiplomacyCountryView {
  return {
    id: 2,
    name: 'France',
    color: '#456f9f',
    controller: 'player',
    relation: 'neutral',
    unreadCount: 0,
    incomingProposalCount: 0,
    ...overrides,
  };
}

describe('diplomacy side drawer', () => {
  it('sorts unread cables first, then incoming proposals and relationship priority', () => {
    const roster = [
      country({ id: 2, name: 'Albania' }),
      country({ id: 3, name: 'Belgium', relation: 'allied' }),
      country({ id: 4, name: 'Yugoslavia', relation: 'war', unreadCount: 1 }),
      country({ id: 5, name: 'Canada', treatyKinds: ['intelligence'] }),
      country({ id: 6, name: 'Finland', relation: 'war' }),
      country({ id: 7, name: 'Germany', unreadCount: 2 }),
      country({ id: 8, name: 'Hungary', incomingProposalCount: 1 }),
    ];
    expect(roster.sort(compareDiplomacyCountries).map(entry => entry.name)).toEqual([
      'Yugoslavia', 'Germany', 'Hungary', 'Belgium', 'Finland', 'Canada', 'Albania',
    ]);
  });

  it('uses player-facing labels for every authoritative relation', () => {
    expect(diplomacyRelationLabel('neutral')).toBe('Neutral');
    expect(diplomacyRelationLabel('allied')).toBe('Allied');
    expect(diplomacyRelationLabel('war')).toBe('At war');
  });

  it('identifies unavailable text cables and directs AI countries to treaty proposals', () => {
    expect(diplomacyContactBlock(country())).toBeNull();
    expect(diplomacyContactBlock(country({ controller: 'ai' }))).toMatch(/treaty proposals are handled by AI/i);
    expect(diplomacyContactBlock(country({ controller: 'neutral' }))).toMatch(/another player/i);
  });

  it('opens treaty proposals from chat and exposes recipient and signatory actions', () => {
    for (const label of ['Propose Treaty', 'View Treaty', 'Send cable']) expect(panel).toContain(`'${label}'`);
    for (const label of ['Accept Treaty', 'Withdraw', 'Cancel Treaty', 'Propose Amendments', 'AI acceptance']) expect(treaty).toContain(`'${label}'`);
    expect(panel).toContain("treatyButton('Declare War')");
    expect(panel).toContain('relationshipActions.append(propose, declareWar)');
    expect(panel).toContain("setAttribute('role', 'log')");
    expect(panel).toContain('text.maxLength = 500');
  });

  it('is a non-modal accessible popup controlled by the diplomacy dock button', () => {
    expect(panel).toContain("const panel = node('section', 'ifg-dip')");
    expect(panel).toContain("const header = node('div', 'ifg-dip__header')");
    expect(panel).toContain("panel.setAttribute('aria-modal', 'false')");
    expect(panel).toContain("panel.setAttribute('aria-labelledby', 'ifg-diplomacy-heading')");
    expect(commandDock).toContain("button.setAttribute('aria-controls', panel)");
    expect(commandDock).toContain("'ifg-diplomacy-panel'");
    expect(commandDock).toContain("current.setAttribute('aria-expanded', 'true')");
    expect(commandDock).toContain("previous.setAttribute('aria-expanded', 'false')");
    expect(gameUi).toContain('dock.render(state.activeSidePanel)');
    expect(gameUi).toContain("diplomacyPanel.render(state.activeSidePanel === 'diplomacy'");
  });

  it('keeps the side layout responsive and honors reduced-motion preferences', () => {
    expect(css).toMatch(/\.ifg-dip\s*\{[\s\S]*?left: calc\(var\(--ifg-dock-width\)/);
    expect(css).toContain('@media (max-width: 680px)');
    expect(css).toContain('grid-template-columns: minmax(0, 1fr);');
    expect(css).toContain('@media (max-height: 520px) and (orientation: landscape)');
    expect(css).toContain('env(safe-area-inset-bottom)');
    expect(css).toMatch(/\.ifg-dip__roster\s*\{[^}]*min-width: 0;[^}]*overflow: hidden;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?animation: none;/);
  });

  it('does not rebuild the country ledger for unrelated simulation ticks', () => {
    expect(main).toContain('if (signature === lastSignature) return');
    expect(main).not.toContain('projection.simulationTick');
  });

  it('ships the cable watermark used in the diplomacy panel', () => {
    const asset = path.join(root, 'public/ui/diplomatic-cable-watermark.png');
    expect(existsSync(asset)).toBe(true);
    expect(css).toContain("url('/ui/diplomatic-cable-watermark.png')");
    expect(viteConfig).toContain("{ src: 'public/ui', dest: '.' }");
  });
});
