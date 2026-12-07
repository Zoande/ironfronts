/** Run against Vite with a built campaign world. Pass a directory for the JPEG sequence. */
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const [directory,first='0',last='5']=process.argv.slice(2);
if(!directory) throw Error('Provide a directory for the frames');
await mkdir(directory,{recursive:true});
const origin=process.env.IRONFRONTS_ORIGIN ?? 'http://127.0.0.1:5173';
const browser=await chromium.launch({
  executablePath:process.env.IRONFRONTS_BROWSER ?? '/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-webgpu','--enable-features=Vulkan',
    '--use-vulkan=swiftshader','--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
try {
  const page=await browser.newPage({viewport:{width:720,height:405}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route(origin+'/__roster',route=>route.fulfill({contentType:'text/html',
    body:'<style>*{margin:0}canvas{height:100vh;width:100vw;display:block}</style><canvas></canvas>'}));
  await page.goto(origin+'/__roster');
  await page.evaluate(async()=>{
    const {WorldRenderer}=await import('/src/rendering/renderer.ts');
    const renderer=new WorldRenderer(document.querySelector('canvas'),undefined,'high');
    await renderer.initialize(()=>{});
    if(!renderer.deviceReady || renderer.armyOverlays.landUnits.some(unit=>!unit.model))
      throw Error('The review requires WebGPU and all campaign assets');
    renderer.camera.minDistance=10;
    renderer.camera.minimumAltitude=2;
    renderer.setTimeOfDay(14);
    renderer.setTimeMultiplier(0);
    renderer.setRainEnabled(false);
    renderer.setCountryOverlayVisible(false);
    renderer.setBordersVisible(false);
    renderer.setHiddenConnectionsVisible(false);

    const road=[7521,1517];
    let sea;
    for(let radius=100; radius<4200 && !sea; radius+=70){
      for(let i=0;i<32 && !sea;i++){
        const x=road[0]+radius*Math.cos(i*Math.PI/16),z=road[1]+radius*Math.sin(i*Math.PI/16);
        if(z<200||z>renderer.manifest.world.height-200)continue;
        if([-30,0,30].every(dx=>[-40,0,40].every(dz=>renderer.sampleProvince(x+dx,z+dz)===0)))sea=[x,z];
      }
    }
    if(!sea)throw Error('Missing open sea');
    window.rosterFrame=async frame=>{
      const shot=Math.floor(frame/48),t=(frame%48)/16;
      const [x,z]=shot===3?sea:road;
      const models=[];
      const record=(kind,dx,dz,flags,travel=0,phase=kind*.035,heading=0)=>{
        models.push(x+dx,z+dz,0x71879f,kind,kind===18?0:1,1,flags,heading,travel,phase,0,heading,
          x+dx,z+dz-(flags&2?1.5:0),.5,0);
      };
      let distance=38,yaw=-1.05,pitch=.52,height=1.4,lookX=0,lookZ=0;
      renderer.elapsed=frame/16+5;
      if(shot===0){
        record(18,0,0,0);
        record(14,-10,-6,0); record(15,9,-3,0); record(16,-9,10,0);
        distance=56; yaw=-.92; pitch=.71;
      }else if(shot===1){
        const lift=Math.max(0,Math.min(1,(t-.75)/1.35));
        record(18,0,0,0);
        record(14,-2,7-t*5,t<.75?0:130,t*5);
        distance=26; lookX=-2;lookZ=7-t*5;height=1.7+lift*14;
        pitch=.44; yaw=-1.14+t*.12;
      }else if(shot===2){
        const orbit=renderer.elapsed*.44+.48*Math.PI*2;
        record(16,0,0,192,0,.48);
        lookX=18*Math.cos(orbit);lookZ=18*Math.sin(orbit);
        height=16.9;distance=44;pitch=1.04;yaw=orbit+1.30;
      }else if(shot===3){
        record(12,0,-t*2,2,t*2);lookZ=-t*2;distance=35;height=2.3;yaw=-1.08+t*.14;pitch=.40;
      }else if(shot===4){
        record(13,-6,-t*2,2,t*2);record(17,4,-t*2+2,2,t*2);lookZ=-t*2;distance=30;yaw=-.98;pitch=.47;
      }else{
        record(6,0,-t*2,2,t*2);lookZ=-t*2;distance=25;yaw=-1.16;pitch=.43;
      }
      renderer.setArmyMarkers(new Float32Array(0),0,[],Float32Array.from(models),models.length/16);
      renderer.focus(x+lookX,z+lookZ,distance,yaw,pitch);
      renderer.camera.target[1]=(shot===3?0:renderer.sampleHeight(x+lookX,z+lookZ))+height;
      renderer.camera.update(0);
      renderer.updateVisibleTerrainChunks();
      renderer.armyOverlays.updateVisibleUnitModels(renderer.armyVisibility);
      renderer.updateUniforms();
      renderer.render(0,0);
      await renderer.device.queue.onSubmittedWorkDone();
    };
  });
  for(let i=Number(first)*48;i<(Number(last)+1)*48;i++){
    await page.evaluate(i=>window.rosterFrame(i),i);
    await page.screenshot({path:join(directory,String(i).padStart(3,'0')+'.jpg'),quality:92});
  }
  if(errors.length)throw Error(errors.join('\n'));
} finally {
  await browser.close();
}
