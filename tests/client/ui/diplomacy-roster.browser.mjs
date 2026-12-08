// Run with the local Vite server active: node tests/client/ui/diplomacy-roster.browser.mjs
import assert from 'node:assert/strict';
import { launchCheckPage } from '../../../scripts/qa/browser.mjs';

const origin = process.env.IRONFRONTS_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const { browser, page } = await launchCheckPage();

async function openDiplomacy(target) {
  await target.route('**/diplomacy-roster-test', route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div class="ifg"></div>' }));
  await target.goto(`${origin}/diplomacy-roster-test`);
  await target.evaluate(async () => {
    await import('/src/ui/styles/game-ui.css');
    const { createUiStore, createInitialState } = await import('/src/ui/ui-state.ts');
    const { createDiplomacyPresentation } = await import('/src/app/diplomacy-presentation.ts');
    const { createDiplomacyPanel } = await import('/src/ui/diplomacy-panel.ts');
    const names = ['France', 'Belgium', ...Array.from({ length: 20 }, (_, i) => `Office ${i + 1}`), 'Yugoslavia'];
    const countries = Object.fromEntries(names.map((name, i) => [i + 1,
      { id: i + 1, name, color: '#88754d', controller: 'player', username: `Player ${i + 1}` }]));
    const hostileId = names.length;
    const session = { playerCountryId: 1, state: {
      viewerCountryId: 1, countries, relations: { [`1:${hostileId}`]: 'war' },
      diplomacy: { messages: [{ id: 'm1', fromCountryId: hostileId, toCountryId: 1, body: 'Proposing a truce.', sentAtTick: 2 }] },
    } };
    const store = createUiStore(createInitialState());
    const presentation = createDiplomacyPresentation(store, () => undefined);
    const panel = createDiplomacyPanel({
      selectCountry(id) {
        presentation.markDiplomacyRead(session, id);
        render(id);
      },
      close() {}, openPlayerProfile() {}, sendMessage() {}, submitTreaty() {}, treatyQuote() {}, declareWar() {},
      now: () => 0, resources: () => [], respondTrade() {},
    });
    function render(id) {
      presentation.syncDiplomacyView(session, id);
      panel.render(true, store.get().diplomacy);
    }
    document.querySelector('.ifg').append(panel.element);
    render(2);
  });
}

try {
  await openDiplomacy(page);
  assert.equal(await page.getByRole('navigation', { name: 'Foreign countries' }).isVisible(), true);
  assert.equal(await page.locator('.ifg-dip__country').first().locator('strong').textContent(), 'Yugoslavia');

  const phone = await browser.newPage({ viewport: { width: 320, height: 690 }, isMobile: true, hasTouch: true });
  await openDiplomacy(phone);
  const roster = phone.getByRole('navigation', { name: 'Foreign countries' });
  const countries = phone.getByRole('button', { name: 'Countries', exact: true });
  const filter = phone.getByRole('searchbox', { name: 'Filter foreign countries by name' });
  assert.equal(await roster.isVisible(), false);
  assert.equal(await phone.getByRole('log', { name: 'Messages with Belgium' }).isVisible(), true);
  await countries.tap();
  const list = roster.locator('.ifg-dip__country-list');
  assert.equal(await list.evaluate(el => el.clientHeight > 200 && el.scrollHeight > el.clientHeight), true);
  await roster.getByRole('button', { name: 'Yugoslavia, At war, 1 unread message' }).tap();
  assert.equal(await roster.isVisible(), false);
  const hostileChat = phone.getByRole('log', { name: 'Messages with Yugoslavia' });
  assert.match(await hostileChat.textContent(), /Proposing a truce\./);

  await countries.tap();
  assert.equal(await roster.getByRole('button', { name: 'Yugoslavia, At war', exact: true }).isVisible(), true);
  await filter.fill('Office 19');
  assert.equal(await roster.getByRole('button', { name: 'Belgium, Neutral', exact: true }).isVisible(), false);
  await roster.getByRole('button', { name: 'Office 19, Neutral', exact: true }).tap();
  assert.equal(await roster.isVisible(), false);
  assert.equal(await phone.getByRole('log', { name: 'Messages with Office 19' }).isVisible(), true);

  await countries.tap();
  await roster.getByRole('button', { name: 'Treaties', exact: true }).tap();
  await phone.getByRole('button', { name: 'Back', exact: true }).tap();
  assert.equal(await phone.getByRole('log', { name: 'Messages with Office 19' }).isVisible(), true);

  await phone.setViewportSize({ width: 620, height: 360 });
  assert.equal(await roster.isVisible(), true);
  assert.equal(await phone.getByRole('log', { name: 'Messages with Office 19' }).isVisible(), true);
  await filter.fill('Belgium');
  await roster.getByRole('button', { name: 'Belgium, Neutral', exact: true }).tap();
  assert.equal(await phone.getByRole('log', { name: 'Messages with Belgium' }).isVisible(), true);

  await phone.setViewportSize({ width: 844, height: 390 });
  const bounds = await phone.getByRole('dialog', { name: 'Diplomacy' }).boundingBox();
  assert.ok(bounds && bounds.y + bounds.height <= 390);
  await filter.fill('Office 20');
  await roster.getByRole('button', { name: 'Office 20, Neutral', exact: true }).tap();
  assert.equal(await phone.getByRole('log', { name: 'Messages with Office 20' }).isVisible(), true);
  console.log('Unread diplomacy ordering and portrait and landscape phone chat switching passed.');
} finally {
  await browser.close();
}
