/** Replay the same coastal road, clock and visible projections on two checkouts. */
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';

const [directory, quality='high', mode='stills'] = process.argv.slice(2);
if (!directory) throw Error('Pass output directory, quality and film | campaign | stills | bench | canvas');
await mkdir(directory,{recursive:true});
const fallback=mode==='canvas';
const browser=await chromium.launch({executablePath:process.env.IRONFRONTS_BROWSER??'/usr/bin/chromium',
  args:['--no-sandbox','--disable-dev-shm-usage',...(fallback?['--disable-gpu']:['--enable-unsafe-webgpu','--enable-features=Vulkan',
    '--use-vulkan=swiftshader','--use-angle=swiftshader','--enable-unsafe-swiftshader'])]});
const origin=process.env.IRONFRONTS_ORIGIN??'http://127.0.0.1:5173';
const reviewUrl=origin+'/__coastal'+(fallback?'?renderer=canvas2d':'');
try {
  const page=await browser.newPage({viewport:{width:768,height:432},deviceScaleFactor:1});
  page.on('pageerror',error=>console.error(error));
  page.on('console',message=>{if(message.type()==='error')console.error(message.text());});
  await page.route(reviewUrl,route=>route.fulfill({contentType:'text/html',
    body:'<style>*{margin:0}canvas{position:absolute;inset:0;width:100vw;height:100vh;display:block}</style><canvas></canvas>'}));
  await page.goto(reviewUrl);
  await page.evaluate(async ({quality,fallback})=>{
    const {WorldRenderer}=await import('/src/rendering/renderer.ts');
    const {createArmyPresentation}=await import('/src/app/army-presentation.ts');
    const r=new WorldRenderer(document.querySelector('canvas'),undefined,quality);
    await r.initialize(()=>{});
    if(fallback ? r.backend!=='canvas2d' : !r.deviceReady||r.armyOverlays.landUnits.some(u=>!u.model))throw Error('Missing renderer or campaign assets');
    r.setTimeOfDay(14);r.setTimeMultiplier(0);r.setRainEnabled(false);
    r.setCountryOverlayVisible(false);r.setBordersVisible(false);r.setHiddenConnectionsVisible(false);
    const minDistance=r.camera.minDistance,minimumAltitude=r.camera.minimumAltitude;
    const graph=await (await fetch('/world/road-network.json')).json();
    const data=new Float32Array(await (await fetch('/world/road-centerlines.f32')).arrayBuffer());
    const edge=graph.edges.find(e=>e.id===2608);
    const points=[];
    for(let i=0;i<edge.pointCount;i++){
      const j=2*(edge.pointOffset+i),x=data[j],z=data[j+1],last=points.at(-1);
      points.push({x,z,d:last?last.d+Math.hypot(x-last.x,z-last.z):0});
    }
    const point=d=>{
      const i=Math.max(1,points.findIndex(p=>p.d>=d)),a=points[i-1],b=points[i],f=(d-a.d)/(b.d-a.d);
      return {x:a.x+(b.x-a.x)*f,z:a.z+(b.z-a.z)*f};
    };
    let time=0;
    const epoch=1748782800000;Date.now=()=>epoch+time*1000;
    const armies={},session={state:{armies,relations:{'1:2':'war'},provinceOwners:{},
      visionCountryIds:null,provinceBuildings:{},diplomacy:{treaties:[]}},serverNow:()=>Date.now(),playerCountryId:1};
    const selection={selectedArmyIds:new Set(),selectedProvinceId:null};
    const presenter=createArmyPresentation(session,r,selection,{playEffectCue:()=>{}},()=>{});
    const sync=r.setArmyMarkers.bind(r);
    let records=[],lastSync=0;
    r.setArmyMarkers=(a,n,p,m,k,details)=>{lastSync=time;records=Array.from({length:k},(_,i)=>Array.from(m.slice(16*i,16*i+16)));sync(a,n,p,m,k,details);};
    const contact=11,retreat=15,halt=20;
    function project(side){
      const own=side===1,walking=time<contact,leaving=own&&time>=retreat&&time<halt;
      const d=own?Math.min(96,19+7*time)-Math.max(0,Math.min(time,halt)-retreat)*5:Math.max(99,137-3.5*time);
      const dir=own&&!leaving?1:-1,p=point(d),target=point(dir===1?138:12);
      const moving=walking||leaving,engaged=time>=contact&&time<retreat;
      const future=(dir===1?points:points.slice().reverse()).filter(v=>dir*(v.d-d)>.05&&dir*(v.d-(dir===1?138:12))<0);
      const next=point(d+dir*(leaving?5:own?7:3.5)*.24);
      armies[side]={id:String(side),ownerCountryId:side,ownerColor:own?'#9ca775':'#6389a9',own:false,contact:'visible',
        status:leaving?'retreating':engaged?'engaged':moving?'moving':'idle',...p,moveOrder:moving?target:null,
        motion:moving?{targetX:next.x,targetZ:next.z,durationMs:240,sampledAtEpochMs:Date.now()}:undefined,
        moveRoute:moving?[p,...future,target]:[],battleFronts:engaged?[{id:'bend',friendlyBaselineHp:1,enemyBaselineHp:1,
          friendlyHp:own?.6:.92,enemyHp:own?.92:.6}]:[],composition:{domain:'land',unitCount:4,health:1,
          groups:(own?[['infantry',2],['medium-tank',1],['artillery',1]]:[['militia',2],['armored-car',1]])
          .map(([typeId,count])=>({typeId,count,health:1}))}};
    }
    window.frame=async(i,draw)=>{
      const start=performance.now();
      time=i/15;r.elapsed=time;
      const d=Math.min(96,19+time*7)-Math.max(0,Math.min(time,halt)-retreat)*5;
      const p=point(d),a=point(64),b=point(82);
      const yaw=Math.atan2(b.z-a.z,a.x-b.x)+.16;
      const zoom=Math.min(1,Math.max(0,(time-3)/4));
      const campaign=i<45;
      r.camera.minDistance=campaign?minDistance:10;
      r.camera.minimumAltitude=campaign?minimumAltitude:2;
      r.focus(p.x,p.z,campaign?240:101-zoom*30+9*Math.min(1,Math.max(0,(time-retreat)/3)),yaw,campaign?.83:.67);
      r.camera.target[1]=r.sampleHeight(p.x,p.z)+1.4;r.camera.update(0);
      let syncMs=0;
      if(i%3===0){project(1);project(2);const t=performance.now();presenter.syncArmyMarkers();syncMs=performance.now()-t;}
      presenter.spawnOngoingBattleFx();presenter.renderFrame();
      if(!draw)return;
      const beforeAudit=performance.now(),illegal=[];
      if(r.clearGroundPose)for(const m of records){
        const elapsed=time-lastSync,leg=m[14]?Math.max(0,Math.min(1,elapsed/m[14])):0;
        const t=Math.max(0,Math.min(1,elapsed/.42)),angle=Math.atan2(Math.sin(m[7]-m[11]),Math.cos(m[7]-m[11]));
        const turret=(m[6]&8)&&!(m[6]&2)&&![0,7].includes(m[3]);
        const h=m[11]+(turret?0:angle*t*t*(3-2*t));
        if(!r.clearGroundPose(m[0]+(m[12]-m[0])*leg,m[1]+(m[13]-m[1])*leg,h,m[3]))illegal.push(m[3]);
      }
      const auditMs=performance.now()-beforeAudit;
      r.environment.update(1/15,1/15);
      if(!fallback){
        r.updateVisibleTerrainChunks();r.armyOverlays.updateVisibleUnitModels(r.armyVisibility);r.updateUniforms();
      }
      r.render(0,0);
      if(!fallback)await r.device.queue.onSubmittedWorkDone();
      return {ms:performance.now()-start-auditMs,syncMs,triangles:r.frameWorkload.triangles,draws:r.frameWorkload.drawCalls,
        effects:r.armyOverlays?.combatEffects.count??0,illegal,models:records.length,positions:records.map(m=>[m[3],m[0],m[1],m[7]])};
    };
  },{quality,fallback});
  const samples=[];
  for(let i=0;i<=(mode==='campaign'?44:315);i++){
    const draw=mode==='film'||mode==='campaign'||(mode==='bench'?i%6===0:[0,54,102,174,216,267,315].includes(i));
    const s=await page.evaluate(([i,draw])=>window.frame(i,draw),[i,draw]);
    if(!draw)continue;
    samples.push({frame:i,...s});
    if(mode!=='bench')await page.screenshot({path:directory+'/'+String(i).padStart(4,'0')+'.jpg',quality:92});
  }
  await writeFile(directory+'/samples.json',JSON.stringify(samples));
  if(mode==='bench'){
    const warm=samples.slice(5);
    const quantile=(field,p)=>warm.map(s=>s[field]).sort((a,b)=>a-b)[Math.ceil(warm.length*p)-1];
    console.log(JSON.stringify({quality,frames:warm.length,
      frameP95Ms:quantile('ms',.95),markerSyncP95Ms:quantile('syncMs',.95),
      medianDrawCalls:quantile('draws',.5),medianTriangles:quantile('triangles',.5),
      peakEffects:quantile('effects',1)}));
  }
} finally {await browser.close();}
