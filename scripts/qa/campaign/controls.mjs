/** Check local scene settings with a real, scrollable system overlay. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const origin = process.env.IRONFRONTS_ORIGIN ?? 'http://127.0.0.1:5173';
const out = process.argv[2] ?? 'artifacts/settings';
const browser = await chromium.launch({executablePath:process.env.IRONFRONTS_BROWSER ?? chromium.executablePath()});
await mkdir(out, {recursive:true});
try {
  const page = await browser.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const url = origin + '/settings-check';
  await page.route(url, route=>route.fulfill({ contentType:'text/html', body:
    '<meta charset=utf-8><style>body{margin:0} #ui{position:absolute;inset:0;background:#606954}</style><main class="ifg" id="ui"></main>' }));
  for (const [width,height] of [[1280,720],[744,540],[568,320],[412,802],[320,568]]) {
    await page.setViewportSize({width,height});
    await page.goto(url);
    const saved = await page.evaluate(async () => {
      await import('/src/styles.css');
      await import('/src/ui/game-ui.css');
      const {loadScene,saveScene} = await import('/src/graphics/scene-preferences.ts');
      const {createSettingsOverlay} = await import('/src/ui/shell/settings-overlay.ts');
      const initial = loadScene();
      const state = {paused:true,scene:initial,quality:'high',frameRateCap:60,effectiveRenderScale:1};
      const patch = changes => { Object.assign(state,changes); overlay.render(state); };
      const overlay = createSettingsOverlay({
        setScene: value => {
          patch({scene:{...state.scene,...value}});
          saveScene(state.scene);
        },
        togglePause: paused => patch({paused}),
        setQuality: quality => patch({quality}),
        setFrameRateCap: frameRateCap => patch({frameRateCap}),
      });
      document.querySelector('#ui').append(overlay.element);
      overlay.render(state);
      await document.fonts.ready;
      return initial;
    });
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Return to Main Menu');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Return to Map');
    if (width !== 1280) assert.deepEqual(saved,{motion:'reduced',effects:'essential'});
    for (const option of ['motion="full"','effects="full"','motion="reduced"','effects="essential"']) {
      const button = page.locator('[data-'+option+']');
      await button.click();
      assert.equal(await button.getAttribute('aria-pressed'),'true');
    }
    const panel = page.locator('.ifg-overlay__card');
    const excess = await panel.evaluate(p => {
      p.scrollTop=0;
      return [...p.querySelectorAll('button'),p].filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.textContent);
    });
    assert.deepEqual(excess, []);
    await page.screenshot({path:join(out,width+'.png')});
    await page.getByText('Return to Map',{exact:true}).click();
    assert.equal(await panel.isVisible(),false);
    console.log(width,height,'settings saved and controls fit');
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
