/** Matched fleet benchmark using the repository performance harness.
 * node WIP/source/naval/compare.mjs <legacy Vite origin> <new Vite origin> <output dir>
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [legacy,overhaul,output] = process.argv.slice(2);
assert.ok(legacy && overhaul && output);
await mkdir(output,{recursive:true});
const browser = await chromium.launch({
  executablePath:process.env.IRONFRONTS_BROWSER ?? '/usr/bin/chromium',
  args:['--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader',
    '--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const results=[];
try {
  for (const [label,origin] of [['legacy',legacy],['overhaul',overhaul]]) {
    const page=await browser.newPage({viewport:{width:800,height:450}});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.goto(origin+'/perf-harness.html');
    await page.waitForSelector('#loading[hidden]',{state:'attached',timeout:120_000});
    const assets=await page.evaluate(()=>{
      const r=window.__ironfrontsRenderer;
      if (!r.deviceReady) throw new Error('Missing WebGPU device');
      r.stop();
      r.setCountryOverlayVisible(false);
      r.setTimeOfDay(14);
      r.setTimeMultiplier(0);
      r.setRainEnabled(false);
      r.setFrameRateCap(0);
      const x=7423.18,z=524.33;
      const instances=new Float32Array(24*16);
      for(let i=0;i<24;i++) {
        const px=x+(i%6-2.5)*22,pz=z+(Math.floor(i/6)-1.5)*23;
        if(r.sampleProvince(px,pz)!==0) throw new Error('Fleet fixture must be at sea');
        instances.set([px,pz,0x927752,[5,9,10,11][i%4],1,1,2,0,0,i*.029,0,0,px,pz,0,0],16*i);
      }
      r.setArmyMarkers(new Float32Array(0),0,[],instances,24);
      r.focus(x,z,168,-.25,1.08);
      const glbs=performance.getEntriesByType('resource').filter(e=>/\/(transport|battleship|destroyer|submarine)-lod\d\.glb$/.test(e.name));
      return {requests:glbs.map(e=>new URL(e.name).pathname),bytes:glbs.reduce((n,e)=>n+e.encodedBodySize,0)};
    });
    assert.equal(assets.requests.length,12);
    assert.ok(assets.requests.every(path=>path.startsWith(label==='legacy'?'/models/land/':'/models/naval/')));
    await page.evaluate(()=>window.__ironfrontsRenderer.start());
    await page.waitForFunction(()=>window.__ironfrontsRenderer.getPerformanceSnapshot().sampleCount>=12);
    await page.evaluate(()=>window.__ironfrontsRenderer.resetPerformanceSamples());
    await page.waitForFunction(()=>window.__ironfrontsRenderer.getPerformanceSnapshot().sampleCount>=80,
      null,{polling:250,timeout:180_000});
    const report=await page.evaluate(()=>{
      const r=window.__ironfrontsRenderer;
      r.stop();
      const p=r.getPerformanceSnapshot();
      return {samples:p.sampleCount,frameP95Ms:p.frame.p95,gpuP95Ms:p.gpu?.p95,gpuSamples:p.gpuSampleCount,
        drawCalls:p.workload.drawCalls,triangles:p.workload.triangles,
        visible:r.armyOverlays.landUnits.filter(u=>u.layer.count).map(u=>[u.family,u.layer.count])};
    });
    assert.equal(report.visible.reduce((n,[,count])=>n+count,0),24);
    results.push({label,...report,meshBytes:assets.bytes});
    await page.screenshot({path:join(output,label+'-fleet.png')});
    if (label==='overhaul') {
      // Switch while live; all four families must reach the requested resident meshes.
      for(const [quality,expected] of [['low',[13636,6216,5700,6356]],['high',[3594,7602,4238,2888]]]){
        await page.evaluate(level=>window.__ironfrontsRenderer.setQuality(level),quality);
        await page.waitForFunction(counts=>{
          const units=window.__ironfrontsRenderer.armyOverlays.landUnits;
          return [5,9,10,11].every((kind,i)=>units.find(u=>u.kind===kind).model.lods[0].indexCount/3===counts[i]);
        },expected,{timeout:30_000});
      }
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(JSON.stringify(results.at(-1)));
  }
  await writeFile(join(output,'fleet-comparison.json'),JSON.stringify({
    renderer:'Chromium WebGPU / SwiftShader',preset:'High',viewport:[800,450],cameraDistance:168,results
  },null,2)+'\n');
} finally { await browser.close(); }
