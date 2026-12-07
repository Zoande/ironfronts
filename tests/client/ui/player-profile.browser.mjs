// Run with the local Vite server active: node tests/client/ui/player-profile.browser.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchCheckPage } from '../../../scripts/qa/browser.mjs';

const origin = process.env.IRONFRONTS_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const { browser, page, errors } = await launchCheckPage({ width: 1440, height: 900 });
page.setDefaultTimeout(10_000);

try {
  await page.route('**/player-profile-test', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Player Profile QA</title><body style="margin:0;background:#28342b"></body>',
  }));
  await page.goto(`${origin}/player-profile-test`);
  await page.evaluate(async () => {
    const { mountGameUi } = await import('/src/ui/shell/game-ui.ts');
    const { createUiStore, createInitialState } = await import('/src/ui/ui-state.ts');
    const { createPlayerProfilePresentation } = await import('/src/app/player-profile-presentation.ts');
    const { commanderProfileFromXp } = await import('/packages/protocol/src/lobby.ts');
    const germany = { id: 1, name: 'Germany', username: 'WestCommand', color: '#556e55', controller: 'player' };
    const france = { id: 2, name: 'France', username: 'FrontCommand', color: '#687e9a', controller: 'player', relation: 'war' };
    const italy = { id: 3, name: 'Italy', color: '#92835b', controller: 'ai', relation: 'neutral' };
    const otherCountries = ['Belgium', 'Poland', 'Denmark', 'Portugal', 'Spain', 'Norway', 'Sweden', 'Greece', 'Romania', 'Türkiye', 'United Kingdom', 'United States']
      .map((name, index) => ({ ...italy, id: index + 4, name }));
    const countries = [france, italy, ...otherCountries];
    const ownCountry = { industryCapacity: 18, technologies: {}, researchSlots: [] };
    const session = {
      state: {
        campaignProfile: { landProvinces: 1200, rankedCountries: 35 },
        countries: {
          1: { ...germany, combatRecord: { kills: 12, deaths: 8 }, territory: { rank: 1, controlled: 195, homeland: 170, retained: 156, capital: { name: 'Berlin', controlled: true }, locate: { x: 10, z: 2 } } },
          2: { ...france, combatRecord: { kills: 128, deaths: 80 }, territory: { rank: 3, controlled: 153, homeland: 146, retained: 133, capital: { name: 'Paris', controlled: true }, locate: { x: 20, z: 4 } } },
          3: { ...italy, combatRecord: { kills: 0, deaths: 0 }, territory: { rank: null, controlled: 0, homeland: 71, retained: 0, capital: { name: 'Rome', controlled: false }, locate: { x: 30, z: 6 } } },
        },
        relations: { '1:2': 'war' },
        ownCountry,
        armies: {
          land: { own: true, ownerCountryId: 1, composition: { domain: 'land', unitCount: 48, hp: 300, maxHp: 400 }, supply: { current: 74, capacity: 100 } },
          fleet: { own: true, ownerCountryId: 1, composition: { domain: 'naval', unitCount: 5, hp: 75, maxHp: 100 } },
        },
      },
      playerCountryId: 1, ownCountry, fresh: true,
    };
    const store = createUiStore(createInitialState({
      phase: 'in-game', activeSidePanel: 'diplomacy',
      commanderProfile: commanderProfileFromXp(462, []),
      playerCountry: { ...germany, power: { total: 219087, military: 158000, territory: 58800, economy: 2287 } },
      diplomacy: {
        viewerCountryId: 1, viewerIdentity: germany, viewerName: 'Germany', countries, selectedCountryId: 2,
        messages: Array.from({ length: 20 }, (_, index) =>
          ({ id: `m${index}`, fromCountryId: 2, toCountryId: 1, body: `Cable ${index + 1} received.`, sentAtTick: index })),
        proposals: [], tradeProposals: [], treaties: [], busy: null, feedback: null,
      },
    }));
    const profile = createPlayerProfilePresentation(session, store);
    window.profileTest = { store, session, profile, focusPoints: [], commanderProfileFromXp };
    const actions = new Proxy({
      openPlayerProfile: profile.open,
      closePlayerProfile: profile.close,
      selectDiplomacyCountry: id => store.patch({ diplomacy: { ...store.get().diplomacy, selectedCountryId: id } }),
      diplomacyNow: () => Date.now(),
      navSelect: panel => store.patch({ playerProfile: null, activeSidePanel: store.get().activeSidePanel === panel ? null : panel }),
      focusWorld: (x, z) => window.profileTest.focusPoints.push([x, z]),
    }, { get: (target, key) => target[key] ?? (() => undefined) });
    mountGameUi(store, actions);
  });

  const profile = page.getByRole('dialog', { name: 'Player Profile' });
  const topbar = page.getByRole('banner', { name: 'Strategic command bar' });
  const identity = topbar.getByRole('button', { name: 'Open player profile for WestCommand' });
  const power = topbar.getByRole('group', { name: 'Power 219,087' });
  const topProgress = topbar.getByRole('progressbar', { name: 'Commander XP to next level' });
  const profileProgress = profile.getByRole('progressbar', { name: 'Commander XP to next level' });
  await power.waitFor();
  assert.equal(await topProgress.getAttribute('aria-valuetext'), '162 / 300 XP toward level 4');
  await page.evaluate(() => {
    const { store } = window.profileTest;
    const player = store.get().playerCountry;
    store.patch({ playerCountry: { ...player, power: { ...player.power, total: 220087, military: 159000 } } });
  });
  await topbar.getByRole('group', { name: 'Power 220,087' }).waitFor();
  await page.evaluate(() => {
    const { store } = window.profileTest;
    const player = store.get().playerCountry;
    store.patch({ playerCountry: { ...player, power: { ...player.power, total: 219087, military: 158000 } } });
  });
  await page.evaluate(() => window.profileTest.store.patch({ activeSidePanel: null }));
  await identity.locator('.ifg-topbar__flag').click();
  await profile.getByRole('heading', { name: 'Germany', exact: true }).waitFor();
  assert.equal(await profileProgress.getAttribute('aria-valuetext'), await topProgress.getAttribute('aria-valuetext'));
  await page.evaluate(() => {
    const { store, profile, commanderProfileFromXp } = window.profileTest;
    store.patch({ commanderProfile: commanderProfileFromXp(600, []) });
    profile.refresh();
  });
  await profile.getByText('Level 4', { exact: true }).waitFor();
  assert.equal(await topProgress.getAttribute('aria-valuetext'), '0 / 400 XP toward level 5');
  await page.keyboard.press('Escape');
  assert(await identity.evaluate(node => node === document.activeElement));
  await identity.getByText('WestCommand', { exact: true }).click();
  await profile.getByRole('heading', { name: 'Germany', exact: true }).waitFor();
  await profile.getByRole('button', { name: 'Close player profile' }).click();
  await page.evaluate(() => window.profileTest.store.patch({ activeSidePanel: 'diplomacy' }));
  const ledger = page.locator('.ifg-dip__country-list');
  const filter = page.getByRole('searchbox');
  const frenchCable = page.getByRole('textbox', { name: 'Message France' });
  await frenchCable.fill('Draft to preserve');
  const cableLog = page.getByRole('log', { name: 'Messages with France' });
  const scroll = await cableLog.evaluate(node => { node.scrollTop = 42; return node.scrollTop; });
  assert(scroll > 0);
  await filter.fill('ita');
  const italianFlag = ledger.getByRole('button', { name: 'Open player profile for Italy', exact: true });
  await italianFlag.click();
  await profile.getByRole('heading', { name: 'Italy', exact: true }).waitFor();
  assert(await frenchCable.isVisible());
  assert(await profile.getByRole('button', { name: 'Send Message' }).isDisabled());
  assert(await profile.getByRole('button', { name: 'Treaties' }).isEnabled());
  assert.equal(await profile.getByText('Defeated', { exact: true }).count(), 0);
  await page.keyboard.press('Escape');
  assert(await profile.isHidden());
  assert(await italianFlag.evaluate(node => node === document.activeElement));
  assert.equal(await filter.inputValue(), 'ita');
  assert.equal(await frenchCable.inputValue(), 'Draft to preserve');
  assert.equal(await cableLog.evaluate(node => node.scrollTop), scroll);

  await filter.fill('');
  await page.getByRole('button', { name: 'Italy, Neutral', exact: true }).click({ position: { x: 120, y: 12 } });
  assert.equal(await page.evaluate(() => window.profileTest.store.get().diplomacy.selectedCountryId), 3);
  await page.locator('.ifg-dip__cable-identity').getByRole('heading', { name: 'Italy' }).waitFor();
  assert(await profile.isHidden());
  const frenchUsername = ledger.getByRole('button', { name: 'Open player profile for FrontCommand of France' });
  await frenchUsername.focus();
  await page.keyboard.press('Enter');
  await profile.getByRole('heading', { name: 'France', exact: true }).waitFor();
  assert.equal(await profileProgress.count(), 0);
  assert(await profile.getByText('At War', { exact: true }).isVisible());
  assert(await profile.getByText('1.60', { exact: true }).isVisible());
  assert(await profile.getByText('Limited Intelligence').isVisible());
  assert.equal(await profile.getByText('National Development').count(), 0);

  await mkdir('artifacts', { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'artifacts/player-profile.png' });
  const bounds = await profile.boundingBox();
  assert(bounds.width >= 850 && bounds.width <= 950);
  const drag = await profile.getByRole('heading', { name: 'Player Profile' }).boundingBox();
  await page.mouse.move(drag.x + 30, drag.y + 6);
  await page.mouse.down();
  await page.mouse.move(drag.x + 75, drag.y + 28, { steps: 4 });
  await page.mouse.up();
  assert((await profile.boundingBox()).x > bounds.x + 20);
  await page.evaluate(() => {
    const { session, profile } = window.profileTest;
    session.state.countries[2] = { ...session.state.countries[2], combatRecord: { kills: 128, deaths: 64 } };
    profile.refresh();
  });
  await profile.getByText('2.00', { exact: true }).waitFor();
  await profile.getByRole('button', { name: 'Send Message' }).click();
  await frenchCable.waitFor();
  assert.equal(await frenchCable.inputValue(), 'Draft to preserve');
  assert(await frenchCable.evaluate(node => node === document.activeElement));

  const frenchHeader = page.locator('.ifg-dip__cable-identity').getByRole('button', { name: 'Open player profile for France, player FrontCommand', exact: true });
  await frenchHeader.click();
  await profile.getByRole('button', { name: 'Locate Country' }).click();
  assert.deepEqual(await page.evaluate(() => window.profileTest.focusPoints), [[20, 4]]);
  await frenchHeader.click();
  await profile.getByRole('button', { name: 'Treaties' }).click();
  const treaty = page.locator('dialog[open]');
  await treaty.waitFor();
  await treaty.evaluate(node => node.close());

  await page.locator('.ifg-dip__home').getByRole('button', { name: 'Open player profile for Germany, player WestCommand', exact: true }).click();
  await profile.getByRole('heading', { name: 'Military Intelligence' }).waitFor();
  assert.equal(await profile.getByText('National Development').count(), 0);
  assert(await profile.getByText('53', { exact: true }).isVisible());
  await page.screenshot({ path: 'artifacts/player-profile-own.png' });
  await profile.getByRole('button', { name: 'Close player profile' }).click();
  await page.setViewportSize({ width: 390, height: 800 });
  const [identityBox, powerBox, resourceBox, progressBox] = await Promise.all([
    identity.boundingBox(), power.boundingBox(), topbar.getByRole('group', { name: 'National resources' }).boundingBox(),
    topbar.locator('.ifg-commander-progress').boundingBox(),
  ]);
  assert(identityBox.x + identityBox.width <= powerBox.x && powerBox.x + powerBox.width <= 390);
  assert(powerBox.y + powerBox.height <= progressBox.y && progressBox.y + progressBox.height <= resourceBox.y);
  assert(progressBox.x <= identityBox.x && progressBox.x + progressBox.width >= powerBox.x + powerBox.width - 1);
  await frenchHeader.click();
  const narrow = await profile.boundingBox();
  assert(narrow.x >= 0 && narrow.x + narrow.width <= 390 && narrow.y + narrow.height <= 800);
  assert(await profile.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await page.screenshot({ path: 'artifacts/player-profile-narrow.png' });
  await page.evaluate(() => {
    window.profileTest.session.fresh = false;
    window.profileTest.profile.refresh();
  });
  await profile.getByText('Awaiting live update', { exact: false }).waitFor();
  assert(await profile.getByRole('button', { name: 'Treaties' }).isDisabled());

  const gameErrors = errors.filter(error => !error.startsWith('console: [vite] failed to connect to websocket')
    && !/^console: WebSocket connection to 'ws:\/\/[^']+\/?\?token=/.test(error));
  assert.deepEqual(gameErrors, []);
  console.log('Player Profile passed desktop and narrow-window browser checks.');
} finally {
  await browser.close();
}
