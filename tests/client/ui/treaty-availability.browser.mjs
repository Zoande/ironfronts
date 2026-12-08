// Run with the local Vite server active: node tests/client/ui/treaty-availability.browser.mjs
import assert from 'node:assert/strict';
import { launchCheckPage } from '../../../scripts/qa/browser.mjs';

const origin = process.env.IRONFRONTS_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const { browser, page, errors } = await launchCheckPage();
try {
  await page.route('**/treaty-availability-test', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  await page.goto(`${origin}/treaty-availability-test`);
  await page.evaluate(async () => {
    const { fixture } = await import('/tests/helpers/simulation.ts');
    const { applyCommand } = await import('/src/game/commands.ts');
    const { setRelation } = await import('/src/game/game-state.ts');
    const { projectFor } = await import('/apps/game-server/src/projection.ts');
    const { createUiStore, createInitialState } = await import('/src/ui/ui-state.ts');
    const { createDiplomacyPresentation } = await import('/src/app/diplomacy-presentation.ts');
    const { createDiplomacyPanel } = await import('/src/ui/diplomacy-panel.ts');
    const now = 1_790_000_000_000;

    function check(condition, message) { if (!condition) throw new Error(message); }
    function campaign() {
      const ctx = { ...fixture(), wallTimeMs: now };
      Object.assign(ctx.state.provinceOwners, { 10: 1, 11: 2, 12: 3 });
      ['Germany', 'France', 'Italy'].forEach((name, i) => { ctx.state.countries[i + 1].name = name; });
      return ctx;
    }
    function propose(ctx, countryId, targetCountryId, terms) {
      const result = applyCommand(ctx, { type: 'proposeTreaty', countryId, targetCountryId, durationDays: 3, ...terms });
      check(result.ok, result.reason);
      return result.orderId;
    }
    function sign(ctx, from, to, terms) {
      const treatyId = propose(ctx, from, to, terms);
      const result = applyCommand(ctx, { type: 'respondTreaty', countryId: to, treatyId, action: 'accept' });
      check(result.ok, result.reason);
    }
    function openPanel(ctx) {
      const store = createUiStore(createInitialState());
      const presentation = createDiplomacyPresentation(store, () => undefined);
      const session = { playerCountryId: 1 };
      const submitted = [];
      function refresh(countryId) {
        session.state = projectFor(ctx.state, ctx.world, ctx.graph, 1);
        presentation.syncDiplomacyView(session, countryId);
        panel.render(true, store.get().diplomacy);
      }
      const panel = createDiplomacyPanel({
        selectCountry: refresh,
        treatyQuote: countryId => session.state.diplomacy.treatyQuotes[countryId],
        submitTreaty: async command => {
          submitted.push(command);
          const result = applyCommand(ctx, { ...command, countryId: 1 });
          refresh();
          return result;
        },
        close() {}, openPlayerProfile() {}, sendMessage() {}, declareWar() {}, respondTrade() {},
        resources: () => [],
        treatyTerritory: { pick: async () => null, name: () => '' },
      });
      document.body.append(panel.element);
      refresh(2);
      return { panel, refresh, submitted, close: () => { panel.destroy(); panel.element.remove(); } };
    }
    function button(root, label) {
      const match = [...root.querySelectorAll('button')].find(item => (item.getAttribute('aria-label') ?? item.textContent).trim() === label);
      check(match, `Missing button ${label}`);
      return match;
    }
    const dialog = () => document.querySelector('dialog.ifg-treaty[open]');
    function tile(label, side = 'from') {
      const tile = [...dialog().querySelectorAll(`.ifg-treaty__catalog.is-${side} button`)]
        .find(item => item.getAttribute('aria-label')?.startsWith(`Add ${label} to `));
      check(tile, `Missing ${label} article`);
      return tile;
    }
    const isBlocked = (label, side) => tile(label, side).disabled;

    {
      const ctx = campaign();
      sign(ctx, 2, 1, { kind: 'alliance', name: 'French alliance' });
      const ui = openPanel(ctx);
      check(!button(ui.panel.element, 'Cancel Treaty').disabled, 'An active treaty card must allow immediate cancellation');
      button(ui.panel.element, 'View Treaty').click();
      const cancel = button(dialog(), 'Cancel Treaty');
      check(!cancel.disabled, 'A signed treaty must be immediately cancellable in the reader');
      cancel.click();
      check(ui.submitted[0].action === 'cancel', 'The reader must submit the cancellation');
      check(Object.values(ctx.state.treaties)[0].status === 'cancelled', 'The server must cancel the treaty immediately');
      ui.close();
    }

    {
      const ctx = campaign();
      sign(ctx, 1, 3, { kind: 'alliance', name: 'Italian alliance' });
      propose(ctx, 1, 2, { articles: { from: [{ kind: 'rightOfWay' }], to: [] } });
      const ui = openPanel(ctx);
      button(ui.panel.element, 'Propose Treaty').click();
      check(!isBlocked('Alliance'), 'An Italian alliance must not block an alliance with France');
      check(isBlocked('Right of Way'), 'A pending commitment to France must block a duplicate');
      check(!isBlocked('Right of Way', 'to'), 'France can still offer its own right of way');
      check(isBlocked('Peace Treaty') && isBlocked('Ceasefire'), 'Peace and Ceasefire require war');
      check(!isBlocked('Funds') && !isBlocked('Province Transfer'), 'Transfers should remain available');
      ui.close();
    }
    {
      const ctx = campaign();
      setRelation(ctx.state, 1, 2, 'war', now);
      setRelation(ctx.state, 1, 3, 'war', now);
      sign(ctx, 3, 1, { kind: 'peace', name: 'Italian peace' });
      const ui = openPanel(ctx);
      button(ui.panel.element, 'Propose Treaty').click();
      check(!isBlocked('Peace Treaty') && !isBlocked('Ceasefire'), 'Peace with Italy must not block either option with France');
      check(isBlocked('Alliance'), 'Alliance alone should be blocked during war');
      tile('Peace Treaty').click();
      check(!isBlocked('Alliance') && isBlocked('Ceasefire'), 'A Peace draft unlocks Alliance and excludes Ceasefire');
      ui.close();

      sign(ctx, 1, 2, { kind: 'ceasefire' });
      const truce = openPanel(ctx);
      button(truce.panel.element, 'Propose Treaty').click();
      check(!isBlocked('Peace Treaty') && isBlocked('Ceasefire'), 'An active ceasefire should allow Peace and block another ceasefire');
      truce.close();
    }
    {
      const ctx = campaign();
      setRelation(ctx.state, 1, 2, 'war', now);
      const pact = propose(ctx, 3, 1, { kind: 'defensivePact', name: 'Italian pact' });
      const ui = openPanel(ctx);
      ui.panel.followCableAction(2, 'treaties');
      check(dialog().getAttribute('aria-label') === 'Propose Treaty', 'The France shortcut must offer a new treaty when only Italy has a treaty');
      check(!isBlocked('Peace Treaty'), 'The France shortcut must show France’s current war terms');
      ui.close();

      const reader = openPanel(ctx);
      reader.panel.followCableAction(3, 'treaties');
      check(dialog().getAttribute('aria-label') === 'View Treaty' && dialog().textContent.includes('Italian pact'),
        'The Italy shortcut must open its live treaty');
      reader.close();

      const amend = openPanel(ctx);
      button(amend.panel.element, 'Treaties').click();
      amend.panel.element.querySelector('.ifg-dip__treaty-row').click();
      button(amend.panel.element, 'Propose Amendments').click();
      check(dialog().querySelector('.ifg-treaty__party:last-child strong').textContent === 'Italy', 'The amendment must name Italy');
      const name = dialog().querySelector('input[type="text"]');
      name.value = 'Amended Italian pact';
      name.dispatchEvent(new Event('input'));
      const send = dialog().querySelector('button[type="submit"]');
      check(!send.disabled, 'The amendment must use Italy’s rules even with France selected');
      send.click();
      check(amend.submitted[0].targetCountryId === 3 && amend.submitted[0].amendId === pact,
        'The counterproposal must target Italy and reference the original treaty');
      check(ctx.state.treaties[pact].status === 'amended', 'The server must accept the amended proposal');
      amend.close();
    }
  });
  assert.deepEqual(errors.filter(error => !error.startsWith('console: [vite] failed to connect to websocket')
    && !/^console: WebSocket connection to 'ws:\/\/[^']+\/\?token=/.test(error)), []);
  console.log('Treaty availability, profile shortcuts, and amendments passed browser checks.');
} finally {
  await browser.close();
}
