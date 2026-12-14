/** Isolated renderer fixture: does not connect to accounts or mutate a campaign. */
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const output = new URL('../../artifacts/land-armies/',import.meta.url);
await mkdir(output,{recursive:true});
const windows=process.platform==='win32';
const width=Number(process.env.IRONFRONTS_WIDTH ?? 1600);
const height=Math.round(width*5/8);
const browser = await chromium.launch({
  executablePath: process.env.IRONFRONTS_BROWSER ?? (windows?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/chromium'),
  headless: true, args: ['--enable-unsafe-webgpu',...(windows?[]:['--enable-features=Vulkan','--use-vulkan=swiftshader','--use-angle=swiftshader'])],
});
const page = await browser.newPage({ viewport:{width,height}, deviceScaleFactor:1 });
// Wait for one frame with the latest pose, then drain the GPU queue before
// asking Chrome to copy the canvas. A busy software adapter can otherwise
// spend the entire screenshot timeout rendering more frames of the crowd.
async function capture(file) {
  const before=await page.evaluate(()=>window.landRenderer.unitAnimationTime);
  await page.waitForFunction(t=>window.landRenderer.unitAnimationTime>t,before,{timeout:90_000});
  const stats=await page.evaluate(async()=>{
    const r=window.landRenderer;
    r.stop();
    await r.device.queue.onSubmittedWorkDone();
    return r.getPerformanceSnapshot();
  });
  await page.screenshot({path:fileURLToPath(new URL(file,output))});
  await page.evaluate(()=>window.landRenderer.start());
  return stats;
}
function median(stats) {
  return stats.sampleCount < 10 ? 'too few samples' : stats.frame.median.toFixed(1)+' ms';
}
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('console',message=>{if(message.type()==='error'||(message.type()==='warning'&&!message.text().includes('powerPreference'))) { if(!errors.includes(message.text()))errors.push(message.text()); }});
await page.route('**/__landqa',route=>route.fulfill({contentType:'text/html',body:
  '<html><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}canvas{width:100%;height:100%;display:block}</style><canvas id="world"></canvas></html>'}));
try {
  await page.goto(base+'/__landqa');
  await page.evaluate(async()=>{
    const {WorldRenderer}=await import('/src/rendering/renderer.ts');
    const renderer=new WorldRenderer(document.querySelector('canvas'),undefined,'high');
    await renderer.initialize(()=>{});
    if(!renderer.deviceReady)throw Error('WebGPU unavailable');
    window.landRenderer=renderer;
    renderer.setTimeOfDay(13);renderer.setTimeMultiplier(0);
    renderer.setCountryOverlayVisible(false);
    window.landCenter=[renderer.manifest.showcases.dirtRoad[0]+65,renderer.manifest.showcases.dirtRoad[1]+25];
    renderer.setPerformanceLayerVisibility({trees:false,buildings:false});
    const [x,z]=window.landCenter;
    const models=new Float32Array(8*16);
    for(let side=0;side<2;side++)for(let kind=0;kind<4;kind++){
      const i=side*4+kind;const o=i*16;
      models.set([x+(kind-1.5)*11,z+(side?16:-16),side?0xb69a65:0x547b80,kind,
        1,1,8,side?0:Math.PI,0,kind*.19+side*.071,0,side?0:Math.PI,
        x+(kind-1.5)*11,z+(side?16:-16),0,0],o);
    }
    window.landModels=models;
    renderer.setArmyMarkers(new Float32Array(28),0,[],models,8);
    const {CombatEffectPool}=await import('/src/rendering/combat-effects.ts');
    const {nextLandShot,landMuzzlePosition}=await import('/src/rendering/land-animation.ts');
    const pool=new CombatEffectPool(384);
    let previous=renderer.unitAnimationTime;
    window.firedFamilies=new Set();
    window.landPool=pool;
    // Test the first rendered frame that crosses a release. Polling a
    // 160 ms window misses entire cycles on slow software devices.
    renderer.onFrame=elapsed=>{
      const now=elapsed*1000;
      for(let i=0;i<8;i++){
        const o=i*16,kind=models[o+3],phase=models[o+9];
        const shot=nextLandShot(previous+1e-6,phase,kind);
        if(shot.at>elapsed)continue;
        const socket=renderer.landWeaponSocket(kind);if(!socket)continue;
        const muzzle=landMuzzlePosition(models[o],models[o+1],models[o+7],socket.point,socket.scale);
        const enemy=(i<4?i+4:i-4)*16;
        if(pool.spawnWeaponShot(kind,muzzle.x,muzzle.z,models[enemy],models[enemy+1],{
          height:muzzle.height,now,
        }))window.firedFamilies.add(kind);
      }
      previous=elapsed;
      const packed=pool.collect(now,{x,z},5000);
      window.landFxPeak=Math.max(window.landFxPeak??0,packed.count);
      renderer.setCombatEffects(packed.floats,packed.count);
    };
    renderer.focus(x,z,100,-.55,.85);renderer.start();
  });
  await page.waitForFunction(()=>{
    const visible=window.landRenderer.armyOverlays.landUnits.filter(u=>u.layer.count>0);
    return window.firedFamilies.size===4 && visible.length===4 && visible.every(u=>u.model?.lods.length===3);
  },undefined,{timeout:90_000});
  await page.evaluate(()=>window.landRenderer.resetPerformanceSamples());
  await page.waitForTimeout(1500);
  const close=await capture('in-game-close.png');
  const report=await page.evaluate(()=>({
    loaded:window.landRenderer.armyOverlays.landUnits.map(unit=>({family:unit.family,loaded:!!unit.model,
      triangles:unit.model?.lods.map(lod=>lod.indexCount/3),socket:unit.model?.fireMuzzle})),
    effectsPeak:window.landFxPeak??0,
    firedFamilies:[...window.firedFamilies],
    adapter: {vendor:window.landRenderer.device.adapterInfo?.vendor,architecture:window.landRenderer.device.adapterInfo?.architecture,
      device:window.landRenderer.device.adapterInfo?.device,description:window.landRenderer.device.adapterInfo?.description},
  }));
  report.performance=close;
  await page.evaluate(()=>{
    const r=window.landRenderer,m=window.landModels;
    const socket=r.landWeaponSocket(2);
    window.landPool.clear();
    const at=r.unitAnimationTime*1000;
    window.landPool.spawnWeaponShot(2,m[32],m[33]-socket.point[2]*socket.scale,m[96]+7,m[97],{height:socket.point[1]*socket.scale,now:at});
    r.onFrame=()=>{const packed=window.landPool.collect(at+430,{x:m[32],z:m[33]},5000);r.setCombatEffects(packed.floats,packed.count);};
  });
  await page.waitForTimeout(430);
  await capture('in-game-impact.png');
  await page.evaluate(()=>{
    window.landPool.clear();
    window.landRenderer.onFrame=undefined;window.landRenderer.setCombatEffects(new Float32Array(0),0);
    const r=window.landRenderer,m=window.landModels.slice();
    for(let i=0;i<8;i++) {const o=i*16;m[o+6]=2;m[o+7]=Math.PI/2;m[o+11]=Math.PI/2;m[o+12]=m[o]+20;m[o+14]=4;}
    r.setArmyMarkers(new Float32Array(28),0,[],m,8);
  });
  await page.waitForTimeout(1000);
  await capture('in-game-movement.png');
  await page.evaluate(()=>{
    const r=window.landRenderer;
    r.showArmyDestruction(window.landModels.slice(0,16));
    r.setArmyMarkers(new Float32Array(28),0,[],window.landModels.slice(16),7);
  });
  await page.waitForTimeout(1200);
  await capture('in-game-loss.png');
  for(const distance of [350,1000]){
    await page.evaluate(distance=>window.landRenderer.focus(...window.landCenter,distance,-.55,.85),distance);
    await page.waitForTimeout(800);
    await capture(`in-game-${distance}.png`);
  }
  await page.evaluate(()=>{
    const r=window.landRenderer,[x,z]=window.landCenter;
    const m=new Float32Array(400*16);
    for(let i=0;i<400;i++){
      const px=x+(i%20-9.5)*8,pz=z+(Math.floor(i/20)-9.5)*8;
      m.set([px,pz,0x778465,i%4,1,1,8,0,0,i/401,0,0,px,pz,0,0],i*16);
    }
    r.setArmyMarkers(new Float32Array(28),0,[],m,400);
    r.focus(x,z,350,-.55,.85);r.resetPerformanceSamples();
  });
  await page.waitForTimeout(2500);
  report.crowded=await capture('in-game-crowded.png');
  await page.evaluate(()=>{
    const r=window.landRenderer,m=window.landModels.slice(0,16);
    r.armyOverlays.landGhosts=[];
    const {minimumAltitude,minDistance}=r.camera;
    window.landCameraLimits={minimumAltitude,minDistance};
    m[6]=8;m[7]=Math.PI;m[11]=Math.PI;
    // Both camera limits are relative to the terrain under the figure.
    r.camera.minDistance=10;r.camera.minimumAltitude=3;
    r.setArmyMarkers(new Float32Array(28),0,[],m,1);
    r.focus(m[0],m[1],10,-.82,.33);
  });
  await page.waitForTimeout(800);
  await capture('in-game-infantry.png');
  report.transport=await page.evaluate(()=>{
    const r=window.landRenderer,[cx,cz]=window.landCenter;
    Object.assign(r.camera,window.landCameraLimits);
    let sea;
    for(let radius=60;radius<=900&&!sea;radius+=40)for(let i=0;i<24&&!sea;i++){
      const x=cx+Math.cos(i*Math.PI/12)*radius,z=cz+Math.sin(i*Math.PI/12)*radius;
      if([[0,0],[30,0],[-30,0],[0,30],[0,-30]].every(([dx,dz])=>r.sampleHeight(x+dx,z+dz)<.02&&r.sampleProvince(x+dx,z+dz)===0))sea=[x,z];
    }
    if(!sea)throw new Error('No open water found for transport inspection');
    const [x,z]=sea;
    const m=new Float32Array([x,z,0x547b80,5,1,1,2,0,0,.27,0,0,x,z-35,12,0]);
    r.setArmyMarkers(new Float32Array(28),0,[],m,1);r.focus(x,z,55,-.8,.85);
    window.transportFixture=m;
    return {position:sea};
  });
  await page.waitForFunction(()=>window.landRenderer.armyOverlays.landUnits.some(
    u=>u.kind===5 && u.layer.count && u.model?.lods.length===3),undefined,{timeout:60_000});
  report.transport.loaded=true;
  await capture('in-game-transport.png');
  await page.evaluate(()=>{
    const r=window.landRenderer,m=window.transportFixture;m[6]=0;m[14]=0;
    r.setArmyMarkers(new Float32Array(28),0,[],m,1);
  });
  await page.waitForTimeout(700);
  await capture('in-game-transport-idle.png');
  await page.evaluate(()=>{
    const r=window.landRenderer,m=new Float32Array(9*16);
    m.set(window.landModels);m.set(window.transportFixture,8*16);
    for(let i=0;i<9;i++)m[i*16+6]=0;
    r.armyOverlays.landGhosts=[];r.setPerformanceLayerVisibility({trees:true,buildings:true});
    r.setArmyMarkers(new Float32Array(28),0,[],m,9);
    const [x,z]=window.landCenter,ship=window.transportFixture;
    r.focus((x+ship[0])/2,(z+ship[1])/2,Math.max(300,Math.hypot(ship[0]-x,ship[1]-z)*1.48),-.2,.95);
  });
  await page.waitForFunction(()=>window.landRenderer.armyOverlays.landUnits.filter(u=>u.layer.count>0).length>=5,
    undefined,{timeout:30000});
  report.combinedVisible=await page.evaluate(()=>window.landRenderer.armyOverlays.landUnits.map(unit=>({family:unit.family,count:unit.layer.count})));
  await capture('in-game-combined.png');
  await page.evaluate(()=>window.landRenderer.dispose());
  await writeFile(new URL('runtime-report.json',output),JSON.stringify({...report,errors},null,2));
  const views=[
    ['Mixed land armies','in-game-close.png'],['Shell impact','in-game-impact.png'],
    ['Movement','in-game-movement.png'],['Loss animation','in-game-loss.png'],
    ['400-model scene','in-game-crowded.png'],['Transport underway','in-game-transport.png'],
    ['Transport stopped','in-game-transport-idle.png'],['Infantry detail inspection','in-game-infantry.png'],
    ['All five families in the game world','in-game-combined.png'],
  ];
  await writeFile(new URL('review.html',output),`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Ironfronts unit visual review</title>
    <style>body{margin:0;padding:32px;background:#151b20;color:#eee;font:16px system-ui}main{max-width:1500px;margin:auto}
    h1{font-size:30px}p{color:#b9c5cc;line-height:1.6}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:24px}
    figure{margin:0;background:#222b32;border-radius:8px;overflow:hidden}img{display:block;width:100%;height:auto}figcaption{padding:14px}a{color:#b7d7ed}</style>
    <main><h1>Army and transport visual review</h1><p>Live campaign models from the game renderer.
    All four land types fired during this check; ${errors.length} browser/GPU errors. The scene uses the high graphics preset at ${width} × ${height};
    trees and buildings are hidden for unit inspection and enabled in the combined view. The infantry detail view uses a closer inspection camera than gameplay.</p>
    <p>Frame median: ${median(report.performance)}. 400-model median: ${median(report.crowded)}.
    These local timings are not a guarantee for other devices. <a href="runtime-report.json">Full runtime report</a>.</p>
    <section>${views.map(([title,file])=>`<figure><a href="${file}"><img loading="lazy" src="${file}" alt="${title}"></a><figcaption>${title}</figcaption></figure>`).join('')}</section></main></html>`);
  console.log(JSON.stringify({loaded:report.loaded,errors},null,2));
  const combinedFamilies = ['infantry', 'armored-car', 'medium-tank', 'artillery', 'transport-unknown'];
  const missingCombinedFamily = combinedFamilies.some(family =>
    !report.combinedVisible.some(unit => unit.family === family && unit.count > 0));
  if(errors.length||report.firedFamilies.length!==4||!report.effectsPeak||!report.transport.loaded
    ||report.loaded.some(unit=>!unit.loaded)||missingCombinedFamily)process.exitCode=1;
} finally {await browser.close();}
