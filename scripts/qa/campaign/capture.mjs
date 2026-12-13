/**
 * Deterministic campaign views with the actual renderer, no account required.
 * Usage: node scripts/qa/campaign/capture.mjs artifacts/shots world high [view...]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [out = 'artifacts/shots', map = 'world', quality = 'high', ...names] = process.argv.slice(2);
const origin = process.env.IRONFRONTS_ORIGIN ?? 'http://127.0.0.1:5173';
const canvas = process.env.IRONFRONTS_CANVAS === '1';
const width = Number(process.env.IRONFRONTS_WIDTH ?? 1280);
const samples = Number(process.env.IRONFRONTS_SAMPLES ?? 1);
const url = origin + '/campaign-capture' + (canvas ? '?renderer=canvas2d' : '');
const views = {
  overview: { point: 'center', zoom: map === 'world' ? 8050 : 4060, pitch: 1.35, yaw: 0 },
  region: { point: map === 'world' ? [6960, 1870] : 'center', zoom: 1500, pitch: 1.32, yaw: 0 },
  mountains: { point: 'mountain', zoom: 440, clear: true },
  city: { point: 'urban', zoom: 225, clear: true },
  capital: { point: 'urban', zoom: 520, pitch: 1.35, yaw: 0 },
  street: { point: 'urban', zoom: 108, clear: true, pitch: 0.6 },
  coast: { point: map === 'world' ? [5505, 3190] : 'riverMouth', zoom: 248, clear: true },
  river: { point: 'river', zoom: 410, clear: true },
  sunset: { point: 'urban', zoom: 230, time: 17.5, clear: true },
  night: { point: 'urban', zoom: 280, time: 23, clear: true },
  storm: { point: 'urban', zoom: 230, time: 8.5, rain: true, clear: true },
  ...JSON.parse(process.env.IRONFRONTS_VIEWS ?? '{}'),
};
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.IRONFRONTS_BROWSER ?? chromium.executablePath(),
  args: ['--disable-dev-shm-usage', ...(canvas ? ['--disable-gpu'] : [
    '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  ])],
});
const report = { map, quality, width, samples, errors: [], shots: {} };
try {
  const page = await browser.newPage({ viewport: { width, height: Math.round(width * 9 / 16) }, deviceScaleFactor: 1 });
  page.on('pageerror', e => { console.error(e); report.errors.push(e.message); });
  page.on('console', m => {
    if (m.type() === 'error') report.errors.push(m.text());
    if (['error', 'warning', 'info'].includes(m.type())) console.log(m.text());
  });
  await page.route(url, route => route.fulfill({ contentType: 'text/html',
    body: '<style>*{margin:0}canvas{position:absolute;inset:0;width:100vw;height:100vh;display:block}</style><canvas id="game"></canvas><canvas id="labels"></canvas>' }));
  await page.goto(url);
  report.startup = await page.evaluate(async ({ quality, map, canvas }) => {
    const { WorldRenderer } = await import('/src/rendering/renderer.ts');
    const { createWorldAssetReader } = await import('/src/rendering/world-assets.ts');
    const r = new WorldRenderer(document.querySelector('#game'), document.querySelector('#labels'),
      quality, createWorldAssetReader('/' + map));
    const start = performance.now();
    await r.initialize(() => {});
    if (r.backend !== (canvas ? 'canvas2d' : 'webgpu')) throw new Error('Unexpected backend ' + r.backend);
    r.setTimeMultiplier(0);
    r.setFrameRateCap(0);
    window.renderer = r;
    window.paint = async (scene, frame) => {
      const { point, zoom, pitch = 0.81, yaw = -0.44, time = 15, rain = false, clear = false } = scene;
      const [province, facility, tier] = scene.lot ?? [];
      if (scene.lot || scene.plots || scene.construction) {
        const plots = scene.plots ?? { [province]: { [facility]: tier } };
        r.setProvinceBuildings(plots, scene.construction ?? {});
      }
      const lot = scene.lot && r.facilityLot(province, facility);
      if (scene.lot && !lot) throw new Error('No visible site at ' + scene.lot);
      const coords = lot ? [lot.rect.x, lot.rect.z] : point === 'center' ? [r.manifest.world.width / 2, r.manifest.world.height / 2]
        : typeof point === 'string' ? r.manifest.showcases[point] : point;
      if (!coords) throw new Error('Missing showcase ' + point);
      r.setTimeOfDay(time);
      r.setRainEnabled(rain);
      r.environment.update(0, 2);
      r.setBordersVisible(!clear);
      r.setCountryOverlayVisible(!clear);
      r.setMapMode(scene.mode ?? (clear ? 'clear' : 'balanced'));
      r.setHiddenConnectionsVisible(!clear);
      const pan = scene.pan ?? [0, 0];
      r.focus(coords[0] + pan[0] * frame, coords[1] + pan[1] * frame, zoom, yaw - (lot?.yaw ?? 0), pitch);
      r.elapsed = 14 + frame / 30;
      r.running = true;
      r.previousTime = 1000;
      r.framePacer.reset();
      const begin = performance.now();
      r.frame(1000 + 1000 / 30);
      cancelAnimationFrame(r.frameHandle);
      r.running = false;
      if (r.deviceReady) await r.device.queue.onSubmittedWorkDone();
      const ms = performance.now() - begin;
      return { coords, zoom: r.camera.distance, ms, workload: r.frameWorkload,
        ...(lot ? { lot, yaw: r.camera.yaw } : {}) };
    };
    return { ms: performance.now() - start, backend: r.backend, showcases: r.manifest.showcases };
  }, { quality, map, canvas });
  console.log(report.startup);
  for (const name of names.length ? names : Object.keys(views)) {
    const view = views[name];
    if (!view) throw Error('Unknown view ' + name);
    const durations = [];
    let last;
    for (let frame = samples > 1 ? -3 : 0; frame < samples; frame++) {
      last = await page.evaluate(([scene, i]) => window.paint(scene, i), [view, frame]);
      if (frame >= 0) durations.push(last.ms);
    }
    durations.sort((a, b) => a - b);
    const shot = report.shots[name] = { view, ...last, durations, p95: durations[Math.ceil(samples * 0.95) - 1] };
    console.log(name, shot.coords, shot.zoom, Math.round(shot.p95), 'ms', last.workload.drawCalls, 'draws', last.workload.triangles, 'tris');
    const jpeg = process.env.IRONFRONTS_FORMAT === 'jpg';
    await page.screenshot({ path: join(out, name + (jpeg ? '.jpg' : '.png')), ...(jpeg ? { quality: 92 } : {}) });
  }
  await page.evaluate(() => window.renderer.dispose());
  if (report.errors.length) process.exitCode = 1;
} finally {
  await writeFile(join(out, 'shots.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
