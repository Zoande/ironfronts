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
const height = Number(process.env.IRONFRONTS_HEIGHT ?? Math.round(width * 9 / 16));
const samples = Number(process.env.IRONFRONTS_SAMPLES ?? 1);
const url = origin + '/campaign-capture' + (canvas ? '?renderer=canvas2d' : '');
const views = {
  overview: { point: 'center', zoom: map === 'world' ? 8050 : 4060, pitch: 1.35, yaw: 0 },
  counters: { point: map === 'world' ? [6970, 1940] : 'center', zoom: 620, pitch: 1.42, yaw: 0, counters: true },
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
const report = { map, quality, width, height, samples, errors: [], shots: {} };
try {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.on('pageerror', e => { console.error(e); report.errors.push(e.message); });
  page.on('console', m => {
    if (m.type() === 'error') report.errors.push(m.text());
    if (['error', 'warning', 'info'].includes(m.type())) console.log(m.text());
  });
  await page.route(url, route => route.fulfill({ contentType: 'text/html',
    body: '<link rel="stylesheet" href="/node_modules/@fontsource/bitter/700.css"><style>*{margin:0}canvas{position:absolute;inset:0;width:100vw;height:100vh;display:block}</style><canvas id="game"></canvas><canvas id="labels"></canvas>' }));
  await page.goto(url);
  report.startup = await page.evaluate(async ({ quality, map, canvas, samples }) => {
    const { WorldRenderer } = await import('/src/rendering/renderer.ts');
    const { shorePoint } = await import('/src/rendering/shore-transfer.ts');
    const { lotPoint } = await import('/src/rendering/scenery/districts.ts');
    const { designFor } = await import('/unit-art/collection/catalog.ts');
    const { buildArmyFormation, visualKindForUnit } = await import('/src/rendering/army-map-presentation.ts');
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
      let coords = lot ? [lot.rect.x, lot.rect.z] : point === 'center' ? [r.manifest.world.width / 2, r.manifest.world.height / 2]
        : typeof point === 'string' ? r.manifest.showcases[point] : point;
      if (!coords) throw new Error('Missing showcase ' + point);
      r.setTimeOfDay(time);
      r.setRainEnabled(rain);
      r.environment.update(0, 2);
      r.setBordersVisible(!clear);
      r.setCountryOverlayVisible(!clear);
      r.setMapMode(scene.mode ?? (clear ? 'clear' : 'balanced'));
      r.setHiddenConnectionsVisible(!clear);
      const reference = coords;
      const site = scene.landing && r.transferSite(...(scene.anchor ?? coords), []);
      if (scene.landing && !site) throw new Error('No safe berth at ' + coords);
      const orientation = site ? site.heading - Math.PI : lot?.yaw ?? 0;
      const place = (x, z) => site ? { ...shorePoint(site, z, -x), y: site.height } : lot ? lotPoint(lot, x, z, .225) : { x: reference[0] + x, z: reference[1] + z };
      if (scene.center) {
        const center = place(...scene.center);
        coords = [center.x, center.z];
      }
      const pan = scene.pan ?? [0, 0];
      r.focus(coords[0] + pan[0] * frame, coords[1] + pan[1] * frame, zoom, yaw - orientation, pitch);
      r.elapsed = 14 + frame / 30;
      r.configureScene({ motion: scene.motion ?? 'full', effects: scene.effects ?? 'full' }, false);
      if (scene.actors || scene.operation || scene.counters || window.hadActors) {
        // Each named view starts independently. Two different lineups can
        // otherwise share a phase and inherit each other's travel state.
        if (frame === (samples > 1 ? -3 : 0)) {
          r.resetActors();
          r.setArmyMarkers(new Float32Array(), 0, [], new Float32Array(), 0);
        }
        r.setCombatEffects(new Float32Array(),0);
        const actors = scene.actors ?? [];
        window.hadActors = actors.length > 0 || !!scene.operation || !!scene.counters;
        if (scene.counters) {
          const { sampleCounters } = await import('/scripts/qa/campaign/counters.mjs');
          sampleCounters(r,visualKindForUnit,coords,scene.spacing);
        } else if (scene.operation) {
          const { sampleCrossing, sampleFlight, sampleExchange } = await import('/scripts/qa/campaign/projection.mjs');
          let presenter;
          if(scene.follow) scene.operation.selected=true;
          if (scene.operation.column) {
            const { sampleColumn } = await import('/scripts/qa/campaign/column.mjs');
            const sample = sampleColumn(r,scene,reference);
            presenter=sample.presentation;
            if(scene.operation.track) r.focus(sample.x,sample.z,zoom,yaw-sample.heading,pitch);
          } else if (scene.operation.exchange) sampleExchange(r,scene,reference);
          else if (scene.operation.flight) presenter=sampleFlight(r, scene, lot);
          else presenter=sampleCrossing(r, scene, scene.anchor ?? reference, site);
          if(scene.follow && presenter){
            const id=scene.operation.flight?'flotilla':scene.operation.column?'road':'column';
            r.camera.follow.start(id,true);
            presenter.renderFrame();
            r.camera.update(0);
            if (scene.follow === 'lead') {
              r.camera.follow.setReduced(false);
              for (let i=0;i<60;i++) r.camera.update(1/60);
            }
            if(!r.camera.follow.id)throw Error('Follow target lost');
          }
        } else {
          r.setFieldworks(new Float32Array(), 0);
          const models = new Float32Array(16 * actors.length), details = new Float32Array(2 * actors.length);
          const designs = new Float32Array(actors.length);
          const poses = scene.turn ? new Float32Array(actors.length * 12) : undefined;
          const trails = scene.turn && new (await import('/src/rendering/sea-trails.ts')).SeaTrails();
          for (const [i, [id, x, z, yaw = 0, state = 0, color = 0x3e83ab]] of actors.entries()) {
            const design = designFor(id);
            if (!design) throw Error('Unknown design ' + id);
            const [row] = buildArmyFormation([{ typeId: id.replace(/^packed-/, ''), truck: design.packed, count: 1, health: 1 }]);
            const p = place(x, z);
            const heading = yaw + orientation;
            const flags = state | (lot ? (row.kind >= 14 && row.kind !== 17 ? 0 : 64) | (1 << 21) : 0);
            const deck = lot ? -1 - Math.round(p.y * 16) * 4097 : heading;
            models.set([p.x, p.z, color, row.kind, 1, 1, flags, heading, frame / 30, (i + 1) * .164, 0, heading,
              p.x, p.z, 0, 0], 16 * i);
            designs[i] = design.index;
            if (trails) {
              // Reconstruct a real history, including heading changes through ±π.
              const radius = scene.turn;
              for (let k = -38; k <= 0; k++) {
                const angle = heading + k * 1.5 / radius;
                const x = p.x + (Math.cos(heading) - Math.cos(angle)) * radius;
                const z = p.z + (Math.sin(heading) - Math.sin(angle)) * radius;
                trails.write(poses, i, String(i), design, {
                  x, z, endX: x + 3 * Math.sin(angle), endZ: z - 3 * Math.cos(angle),
                  at: 14 + k * .2, duration: .4, heading: Math.atan2(Math.sin(angle), Math.cos(angle)), turnTo: angle,
                }, r.manifest.world.width, true, false);
              }
            }
            details.set([deck, 1], 2 * i);
          }
          r.setArmyMarkers(new Float32Array(), 0, [], models, actors.length, details, designs, poses);
        }
        if (!canvas) {
          r.updateVisibleTerrainChunks();
          const start = performance.now();
          for (;;) {
            r.armyOverlays.updateVisibleUnitModels(r.armyVisibility);
            const stats = r.armyOverlays.modelStatistics;
            if (scene.preview || (!stats.decoding && !stats.upload)) break;
            if (performance.now() - start > 20_000) throw Error('Model load timed out');
            await new Promise(resolve => requestAnimationFrame(resolve));
          }
        }
      }
      r.running = true;
      r.previousTime = 1000;
      r.framePacer.reset();
      const begin = performance.now();
      r.frame(1000 + 1000 / 30);
      cancelAnimationFrame(r.frameHandle);
      r.running = false;
      if (r.deviceReady) await r.device.queue.onSubmittedWorkDone();
      if (canvas && !scene.preview && (scene.actors || scene.operation) && frame===(samples>1 ? -3 : 0)) {
        // Cold draws use the coarse fallback. Wait only in the capture harness.
        const library = r.canvas2d.units.library;
        if(library) {
          const pending = () => [...library.cache.values()].some(entry => entry.single);
          while(pending()) {
            if(performance.now()-begin>8000)throw Error('Overhead sheet did not load');
            await new Promise(resolve=>requestAnimationFrame(resolve));
          }
          if(samples===1) {
            r.running=true;
            r.elapsed=14;
            r.previousTime=1000;
            r.framePacer.reset();
            r.frame(1000+1000/30);
            cancelAnimationFrame(r.frameHandle);
            r.running=false;
          }
        }
      }
      const ms = performance.now() - begin;
      const hits=[];
      for(const [x,y,target] of scene.picks??[]) {
        const picked=r.pickArmyAt(x,y);
        const ids=r.pickArmiesAt(x,y);
        if(picked!==target || (target && !ids.includes(target))) {
          throw Error('Expected '+target+' at '+x+','+y+' but found '+ids);
        }
        hits.push(picked);
      }
      const models = r.armyOverlays?.landUnits.filter(u => u.layer.count)
        .map(u => ({ design: u.family, count: u.layer.count, detail: u.model?.lods.length ?? 0 }));
      return { coords, ...(hits.length?{hits}:{}), ...(scene.follow?{aim:Array.from(r.camera.target),pitch:r.camera.pitch}:{}), zoom: r.camera.distance, ms, workload: r.frameWorkload, models, library: r.armyOverlays?.modelStatistics,
        ...(site ? { site } : {}), ...(lot ? { lot, yaw: r.camera.yaw } : {}) };
    };
    return { ms: performance.now() - start, backend: r.backend, showcases: r.manifest.showcases };
  }, { quality, map, canvas, samples });
  console.log(report.startup);
  if (process.env.IRONFRONTS_REEL === '1') {
    const { record } = await import('./record.mjs');
    await record(page, out, report, names);
  } else for (const name of names.length ? names : Object.keys(views)) {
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
