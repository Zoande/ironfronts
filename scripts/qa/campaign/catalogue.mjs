/** Exercise the real dossier in a running Vite client. The fixture supplies
 * public catalogue data only and has no access to a game or order callbacks. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const origin = process.env.IRONFRONTS_ORIGIN ?? 'http://127.0.0.1:5173';
const out = process.argv[2] ?? 'artifacts/catalogue';
const url = origin + '/catalogue-check';
const browser = await chromium.launch({
  executablePath: process.env.IRONFRONTS_BROWSER ?? chromium.executablePath(),
  args: ['--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
await mkdir(out, { recursive:true });
try {
  for (const backend of ['webgl2', 'software', 'still']) {
    const page = await browser.newPage({ viewport: { width:1280, height:896 } });
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (r.url().includes('/models/cards/') && !r.ok()) errors.push(r.url()); });
    await page.route(url, route => route.fulfill({ contentType:'text/html', body:
      '<meta charset=utf-8><style>body{margin:0} #ui{position:absolute;inset:0;background:#606954}</style><main class="ifg" id="ui"></main>' }));
    if (backend === 'software') {
      // Even --disable-gpu can leave SwiftShader available in a worker.
      await page.route('**/turntable-worker.ts*', async route => {
        const response = await route.fetch();
        const disable = `const get = OffscreenCanvas.prototype.getContext;
          OffscreenCanvas.prototype.getContext = function(type,...args) {
            return type === 'webgl2' ? null : get.call(this,type,...args);
          };\n`;
        await route.fulfill({ response, body: disable + await response.text() });
      });
    }
    if (backend === 'still') await page.addInitScript(() => { delete window.OffscreenCanvas; });
    await page.goto(url);
    await page.evaluate(async () => {
      await import('/src/styles.css');
      await import('/src/ui/game-ui.css');
      const { UNIT_TYPE_BY_ID } = await import('/src/game/units/unit-catalog.ts');
      const { BUILDINGS } = await import('/src/game/construction.ts');
      const { createCatalogDossier } = await import('/src/ui/catalog-dossier.ts');
      const dossier = createCatalogDossier(id => UNIT_TYPE_BY_ID.get(id), id => BUILDINGS[id]);
      document.getElementById('ui').append(dossier.element);
      window.study = dossier;
      dossier.openUnit('heavy-tank');
      await document.fonts.ready;
    });
    const pane = page.locator('.ifg-study__stage');
    const capture = async label => {
      if (backend !== 'still') await page.waitForSelector('.ifg-study__stage[data-renderer="'+backend+'"]');
      await page.evaluate(async () => {
        await Promise.all([...document.images].map(image => image.decode()));
        await document.fonts.ready;
      });
      const overflow = await page.locator('.ifg-dossier__card').evaluate(card => card.scrollWidth - card.clientWidth);
      assert.ok(overflow <= 1, label + ' has ' + overflow + 'px overflow');
      await page.screenshot({path:join(out,backend+'-'+label+'.png')});
    };
    await capture('one');
    const toggle = page.getByRole('button', { name:'Compare', exact:true });
    await toggle.click();
    await page.locator('.ifg-study__level').last().click();
    assert.equal(await page.locator('.ifg-study__level[aria-pressed=true]').textContent(), '7');
    assert.equal(await page.locator('.ifg-study__level.is-held').textContent(), '1');
    await capture('compare');
    if (backend !== 'still') {
      const area = await pane.boundingBox();
      const x = area.x + area.width / 2, y = area.y + area.height / 2;
      const pixels = pane.locator('canvas');
      const before = await pixels.screenshot();
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x+98,y+42,{steps:10});
      await page.mouse.up();
      await pane.focus();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('+');
      await page.waitForFunction(() => document.querySelector('.ifg-study__stage').matches(':focus[aria-busy=false]'));
      assert.ok(!before.equals(await pixels.screenshot()), 'Study did not update');
      await pane.press('Home');
    }
    await toggle.click();
    await page.evaluate(() => window.study.openUnit('light-fighter-l8'));
    await page.getByRole('button', {name:'Packed',exact:true}).click();
    await capture('packed');
    await page.getByRole('button', {name:'Packed',exact:true}).click();
    await capture('aircraft');
    await page.evaluate(() => window.study.openBuilding('shipyard', 2));
    await toggle.click();
    await page.locator('.ifg-study__level').last().click();
    await capture('shipyard');
    for (const width of [720,390,320]) {
      await page.setViewportSize({width,height:812});
      await capture('port-'+width);
    }
    for (const [id, levels] of [['transport-l3',5], ['infantry-l7',7], ['naval-bomber-l3',8]]) {
      await page.evaluate(unit => window.study.openUnit(unit), id);
      assert.equal(await page.locator('.ifg-study__level').count(), levels);
      await capture(id);
    }
    await page.getByRole('button', { name:'Close information' }).click();
    assert.equal(await page.locator('.ifg-dossier').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log(backend+' catalogue passed');
    await page.close();
  }
} finally {
  await browser.close();
}
