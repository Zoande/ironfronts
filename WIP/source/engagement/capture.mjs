/** Record deterministic projected armies through the production presenter and WebGPU renderer. */
import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
const [dir,mode='film']=process.argv.slice(2);
if(!dir)throw Error('Pass a frame directory and optionally stills');
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.IRONFRONTS_BROWSER??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-webgpu','--enable-features=Vulkan','--use-vulkan=swiftshader','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try {
 const page=await browser.newPage({viewport:{width:864,height:486},deviceScaleFactor:1});
 page.on('pageerror',e=>console.error(e));page.on('console',m=>{if(['warning','error'].includes(m.type()))console.log(m.text())});
 const origin=process.env.IRONFRONTS_ORIGIN??'http://127.0.0.1:5173';
 await page.route(origin+'/__engagement',route=>route.fulfill({contentType:'text/html',body:'<style>*{margin:0}canvas{width:100vw;height:100vh;display:block}</style><canvas></canvas>'}));
 await page.goto(origin+'/__engagement');
 console.log(await page.evaluate(async(mode)=>{
   const {WorldRenderer}=await import('/src/rendering/renderer.ts');
   const {createArmyPresentation}=await import('/src/app/army-presentation.ts');
   const r=new WorldRenderer(document.querySelector('canvas'),undefined,'high');
   await r.initialize(()=>{});if(!r.deviceReady)throw Error('WebGPU unavailable');
   if(r.armyOverlays.landUnits.some(u=>!u.model))throw Error('Missing campaign assets');
   r.setTimeOfDay(14);r.setTimeMultiplier(0);r.setRainEnabled(false);r.setCountryOverlayVisible(false);r.setBordersVisible(false);r.setHiddenConnectionsVisible(false);
   r.camera.minDistance=10;r.camera.minimumAltitude=2;
   const graph=await (await fetch('/world/road-network.json')).json();
   const coords=new Float32Array(await (await fetch('/world/road-centerlines.f32')).arrayBuffer());
   const mid=r.manifest.showcases.dirtRoad;
   const choices=[];
   for(const edge of graph.edges){
     if(edge.dotted||edge.pointCount<60)continue;
     const j=(edge.pointOffset+Math.floor(edge.pointCount/2))*2;
     const x=coords[j],z=coords[j+1],dx=coords[j+28]-coords[j-28],dz=coords[j+29]-coords[j-27],d=Math.hypot(dx,dz);
     if(d<5||r.provinceIdAtWorld(x,z)<0)continue;
     const heights=[];
     for(const ox of [-23,0,23])for(const oz of [-23,0,23])heights.push(r.sampleHeight(x+ox,z+oz));
     if(Math.min(...heights)<2)continue;
     const city=r.provinceCenter(r.provinceIdAtWorld(x,z));
     const proximity=city?Math.hypot(city[0]-x,city[1]-z):Infinity;
     if(proximity>24||proximity<7)continue;
     const cost=Math.max(...heights)-Math.min(...heights)+Math.hypot(x-mid[0],z-mid[1])*.0009;
     choices.push({x,z,ux:dx/d,uz:dz/d,cost,edge:edge.id});
   }
   choices.sort((a,b)=>a.cost-b.cost);
   const {x,z,ux,uz,edge}=choices[0];
   let time=0;
   const epoch=Date.now();Date.now=()=>epoch+time*1000;
   const armies={};
   const province=r.provinceIdAtWorld(x,z);
   const session={state:{armies,relations:{'1:2':'war'},provinceOwners:{},visionCountryIds:null,provinceBuildings:{},diplomacy:{treaties:[]}},
     serverNow:()=>Date.now(),playerCountryId:1};
   const selection={selectedArmyIds:new Set(),selectedProvinceId:null};
   const presentation=createArmyPresentation(session,r,selection,{playEffectCue:()=>{}},()=>{});
   const armor=mode.startsWith('vehicles');
   const point=(d)=>({x:x+d*ux,z:z+d*uz});
   const fps=20,contact=5.8,breakAt=12.4;
   function update(side,t){
     const dir=side===1?1:-1, id=String(side),other=String(3-side);
     const leaving=side===2&&t>=breakAt, fighting=t>=contact&&t<breakAt;
     const d=t<contact?(side===1?-1:1)*(1+5.25*(contact-t)):side===1?-1:1+(leaving?(t-breakAt)*5:0);
     const p=point(d);
     const target=point(leaving?65:dir*55);
     const moving=t<contact||leaving;
     const hp=t<contact?1:Math.max(.3,1-(t-contact)*(side===1?.018:.09));
     const front={id:'road-review',directionNodeId:0,role:'attack',friendlyHp:hp,friendlyBaselineHp:1,
       enemyHp:Math.max(.3,1-(t-contact)*(side===2?.018:.09)),enemyBaselineHp:1};
     armies[id]={id,ownerCountryId:side,ownerColor:side===1?'#a2aa72':'#6289a1',own:false,contact:'visible',
       status:leaving?'retreating':fighting?'engaged':moving?'moving':'idle',...p,moveOrder:moving?target:null,
       moveRoute:moving?[p,target]:[],battleFronts:fighting?[front]:[],composition:{domain:'land',unitCount:8,health:hp,
       groups:[{typeId:armor?(side===1?'armored-car':'medium-tank'):(side===1?'infantry':'militia'),count:armor?2:8,health:hp}]}};
   }
   let last=-1;
   window.review=async(i,draw)=>{
     time=i/fps;r.elapsed=time;
     const yaw=Math.atan2(uz,-ux)+.64+.12*Math.sin(time*.21);
     const distance=61-12*Math.sin(Math.PI*Math.min(time,15)/18)+Math.max(0,time-breakAt)*1.6;
     const city=r.provinceCenter(province);
     const follow=Math.max(0,Math.min(1,(time-breakAt)/5))*.46;
     const tx=x+(city[0]-x)*follow,tz=z+(city[1]-z)*follow;
     r.focus(tx,tz,distance,yaw,.51+.06*Math.sin(time*.26));
     r.camera.target[1]=r.sampleHeight(x,z)+1.4;r.camera.update(0);
     if(i%4===0 || last<0){
       if(time>=breakAt)session.state.provinceOwners[province]=1;
       update(1,time);update(2,time);presentation.syncArmyMarkers();last=i;
     }
     if(armor && r.armyOverlays.fieldworks.count)throw Error('Vehicle-only formation built cover');
     presentation.spawnOngoingBattleFx();presentation.renderFrame();
     if(!draw)return;
     r.environment.update(1/fps,1/fps);r.updateVisibleTerrainChunks();
     r.armyOverlays.updateVisibleUnitModels(r.armyVisibility);r.updateUniforms();r.render(0,0);
     await r.device.queue.onSubmittedWorkDone();
     return [time,r.armyOverlays.fieldworks.count,r.armyOverlays.combatEffects.count];
   };
   return {road:edge,x,z,province,center:r.provinceCenter(province)};
 },mode));
 const picks=new Set([0,44,90,116,158,210,262,330]);
 for(let i=0;i<(mode==='vehicles-film'?165:350);i++){
   const draw=mode==='vehicles-film'?i>=60:mode==='film'||picks.has(i);
   const stats=await page.evaluate(([i,draw])=>window.review(i,draw),[i,draw]);
   if(draw){
     await page.screenshot({path:dir+'/'+String(mode==='vehicles-film'?i-60:i).padStart(4,'0')+'.jpg',quality:92});
     if(picks.has(i))console.log('frame',stats);
   }
 }
} finally { await browser.close(); }
