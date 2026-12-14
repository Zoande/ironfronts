/** Real WebGPU asset/animation verification in an isolated renderer, no account or campaign. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const origin=process.argv[2] ?? 'http://127.0.0.1:5173';
const output=new URL('../../artifacts/land-armies/',import.meta.url);
await mkdir(output,{recursive:true});
const windows = process.platform === 'win32';
const executablePath = process.env.IRONFRONTS_BROWSER
  ?? (windows ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/chromium');
const args = ['--enable-unsafe-webgpu'];
if (!windows) args.push('--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader');
if (process.env.IRONFRONTS_NO_SANDBOX === 'true') args.push('--no-sandbox');
const browser = await chromium.launch({ executablePath, headless: true, args });
try {
  const page=await browser.newPage({viewport:{width:1000,height:700}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'||message.text().includes('Could not load'))errors.push(message.text());});
  await page.route(`${origin}/__fleet-qa`,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}canvas{width:100vw;height:100vh}</style><canvas></canvas>'}));
  await page.goto(`${origin}/__fleet-qa`);
  const loaded=[];
  await page.evaluate(async()=>{
    const {WorldRenderer}=await import('/src/rendering/renderer.ts');
    const r=new WorldRenderer(document.querySelector('canvas'),undefined,'medium');
    window.fleetRenderer=r;
    await r.initialize(()=>{});
    r.setTimeOfDay(13);r.setTimeMultiplier(0);r.setFrameRateCap(12);
    r.setCountryOverlayVisible(false);r.setPerformanceLayerVisibility({trees:false,buildings:false});
    r.camera.minimumAltitude=20;r.camera.minDistance=30;
    if(!r.deviceReady)throw Error('WebGPU unavailable');
    if(r.armyOverlays.modelStatistics.details)throw Error('Details fetched before an army was visible');
  });
  for (const scene of ['land','fleet','airfield']) {
    const report=await page.evaluate(async scene=>{
      const r=window.fleetRenderer;
      let center=scene!=='fleet' ? [r.manifest.showcases.dirtRoad[0]+65,r.manifest.showcases.dirtRoad[1]+25] : null;
      if (!center) {
        const [cx,cz]=r.manifest.showcases.dirtRoad;
        for(let radius=100;radius<=3000&&!center;radius+=100)for(let angle=0;angle<32&&!center;angle++) {
          const x=cx+Math.cos(angle*Math.PI/16)*radius,z=cz+Math.sin(angle*Math.PI/16)*radius;
          if ([[0,0],[100,0],[-100,0],[0,100],[0,-100]].every(([dx,dz])=>r.sampleProvince(x+dx,z+dz)===0)) center=[x,z];
        }
      }
      if (!center) throw new Error('No clear water found');
      const [x,z]=center;
      const kinds=scene==='land' ? [0,1,2,3,4,6,7,8,13,17] : scene==='fleet' ? [5,9,10,11,12] : [14,15,16,18,19];
      const models=new Float32Array(kinds.length*16);
      kinds.forEach((kind,i)=>{
        const px=x+(i-(kinds.length-1)/2)*(scene==='fleet'?35:18),pz=z;
        models.set([px,pz,0x547b80,kind,1,1,scene==='fleet'?2:(kind>=14&&kind<=16)||kind===19?128:0,.2,0,i*.071,0,.2,px,pz,0,0],i*16);
      });
      r.setArmyMarkers(new Float32Array(28),0,[],models,kinds.length);
      r.focus(x,z,scene==='fleet'?250:190,-.35,.95);
      r.updateVisibleTerrainChunks();
      const start=performance.now();
      for (;;) {
        r.armyOverlays.updateVisibleUnitModels(r.armyVisibility);
        const units=r.armyOverlays.landUnits.filter(u=>u.layer.count>0);
        if(kinds.every(k=>units.some(u=>u.kind===k && u.model?.lods.length===3))){
          const visible=units.map(u=>({kind:u.kind,family:u.family,lods:u.model.lods.length}));
          r.updateUniforms();
          r.render(0,0);
          await r.device.queue.onSubmittedWorkDone();
          return {scene,kinds,center,visible};
        }
        if(performance.now()-start>20_000)throw Error(scene+' missing details for '+kinds.filter(
          k=>!units.some(u=>u.kind===k && u.model?.lods.length===3)));
        await new Promise(resolve=>requestAnimationFrame(resolve));
      }
    },scene);
    loaded.push(...report.visible);
    await page.screenshot({path:fileURLToPath(new URL(`roster-${scene}.png`,output)),timeout:30000});
    console.log(JSON.stringify(report));
  }
  assert.equal(new Set(loaded.map(u=>u.kind)).size,20);
  await page.evaluate(()=>window.fleetRenderer.dispose());
  assert.deepEqual(errors,[]);
  await writeFile(new URL('fleet-runtime-report.json',output),JSON.stringify({loaded,errors},null,2));
} finally {await browser.close();}
