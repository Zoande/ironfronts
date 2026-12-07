/** Deterministic capture of the live WorldRenderer and its regular army formation draw.
 * Start Vite after npm run build:world. Run with a destination outside the checkout.
 * node unit-art/source/naval/capture.mjs transport /tmp/transport-frames [frame-count]
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [family = 'transport', directory, frameCount = '216'] = process.argv.slice(2);
const kinds = { transport: 5, destroyer: 10, battleship: 9, submarine: 11, fleet: 5 };
assert.ok(directory && kinds[family]);
await mkdir(directory, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.IRONFRONTS_BROWSER ?? '/usr/bin/chromium',
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('console', message => {
    if (['error','warning'].includes(message.type())) console.log(message.text());
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const origin = process.env.IRONFRONTS_ORIGIN ?? 'http://127.0.0.1:5173';
  await page.route(origin+'/__naval-review', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><style>*{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas>',
  }));
  await page.goto(origin+'/__naval-review');
  const model = await page.evaluate(async ({family, kind}) => {
    const {WorldRenderer} = await import('/src/rendering/renderer.ts');
    const r = new WorldRenderer(document.querySelector('canvas'), undefined, 'high');
    await r.initialize(()=>{});
    if (!r.deviceReady) throw new Error('Review requires the game WebGPU renderer');
    const unit = r.armyOverlays.landUnits.find(unit=>unit.kind===kind);
    if (!unit.model) throw new Error('Missing '+family+' mesh');
    r.setCountryOverlayVisible(false);
    r.setTimeOfDay(14);
    r.setTimeMultiplier(0);
    r.setRainEnabled(false);
    if (family !== 'fleet') {
      r.camera.minDistance = 10;
      r.camera.minimumAltitude = 3;
    }
    const [cx,cz] = r.manifest.showcases.dirtRoad;
    let center;
    for (let radius=90;radius<4200 && !center;radius+=70) {
      for (let i=0;i<32 && !center;i++) {
        const x=cx+radius*Math.cos(i*Math.PI/16), z=cz+radius*Math.sin(i*Math.PI/16);
        if (z<200 || z>r.manifest.world.height-200) continue;
        if ([-80,0,80].every(dx=>[-100,0,100].every(dz=>r.sampleProvince(x+dx,z+dz)===0))) center=[x,z];
      }
    }
    if (!center) throw new Error('No sea lane found');
    const [x,z]=center;
    const speed = family === 'submarine' ? 1.65 : 2.8;
    const scale = {transport:1, destroyer:1.26, battleship:1.68, submarine:1.10}[family];
    const formation = family === 'fleet'
      ? [[5,-8,-19],[9,0,12],[10,25,-5],[11,-30,4]] : [[kind,0,0]];
    const models=new Float32Array(formation.length*16);
    formation.forEach(([ship,dx,dz],i)=>{
      const px=x+dx,pz=z+dz;
      models.set([px,pz,0x927752,ship,1,1,2,0,0,.17+i*.12,0,0,px,pz-speed*12,12,0],16*i);
    });
    r.setArmyMarkers(new Float32Array(0),0,[],models,formation.length);
    window.reviewFrame = async t => {
      r.elapsed=t;
      const yaw=-1.98+.11*t;
      const pitch=.50+.12*(1-Math.cos(t*.56));
      const distance=scale*(24+.55*t);
      r.camera.target[1]=1.20;
      if (family==='fleet') r.focus(x,z-speed*t,108+22*t,-.58+.055*t,1.02);
      else r.focus(x,z-speed*t,distance,yaw,pitch);
      r.camera.update(0);
      r.environment.update(1/24,1/24);
      r.updateVisibleTerrainChunks();
      r.armyOverlays.updateVisibleUnitModels(r.armyVisibility);
      for (const [k] of formation) {
        const drawn=r.armyOverlays.landUnits.find(u=>u.kind===k);
        if (drawn?.layer?.count !== 1) throw new Error('Ship culled from shot: '+k);
      }
      r.updateUniforms();
      r.render(0,0);
      await r.device.queue.onSubmittedWorkDone();
    };
    return {family, center, triangles:unit.model.lods.map(lod=>lod.indexCount/3)};
  }, {family, kind:kinds[family]});
  console.log(JSON.stringify(model));
  for (let i=0;i<Number(frameCount);i++) {
    await page.evaluate(time=>window.reviewFrame(time),i/24);
    await page.screenshot({path:join(directory,String(i).padStart(4,'0')+'.jpg'),quality:95});
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
