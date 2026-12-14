import { createArmyPresentation } from '/src/app/army-presentation.ts';
import { wrappedDeltaX } from '/src/game/geometry.ts';

export function road(r, center) {
  const edges = r.roadNetwork.edges;
  const data = r.roadCenterlines;
  const width = r.manifest.world.wrapX ? r.worldWidth : 0;
  let best = Infinity, at, edge;
  for (const e of edges) {
    let walked = 0;
    for (let i=e.pointOffset+1; i<e.pointOffset+e.pointCount; i++) {
      const n = i*2;
      const x = data[n-2], z = data[n-1];
      const dx = wrappedDeltaX(x,data[n],width), dz = data[n+1]-z;
      const length = Math.hypot(dx,dz);
      if (length<.001) continue;
      const sx = wrappedDeltaX(x,center[0],width), sz = center[1]-z;
      const s = Math.min(1,Math.max(0,(sx*dx+sz*dz)/(length*length)));
      const d = Math.hypot(sx-dx*s,sz-dz*s);
      if (d<best) { best=d; at=walked+s*length; edge=e; }
      walked+=length;
    }
  }
  if (!edge || best>40) throw Error('No road near '+center);
  const points=[];
  let length=0;
  for(let i=0;i<edge.pointCount;i++){
    const n=(edge.pointOffset+i)*2;
    const prev=points.at(-1);
    const x=prev?prev.x+wrappedDeltaX(prev.x,data[n],width):data[n], z=data[n+1];
    if(prev)length+=Math.hypot(x-prev.x,z-prev.z);
    points.push({x,z,length});
  }
  return (distance,sign)=>{
    const d=Math.min(length,Math.max(0,at+distance));
    let i=1;
    while(i+1<points.length && points[i].length<d)i++;
    const a=points[i-1], b=points[i], t=(d-a.length)/Math.max(.0001,b.length-a.length);
    const x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t;
    const route=sign===1?points.slice(i):points.slice(0,i).reverse();
    return {x,z,route:route.map(({x,z})=>({x,z})), heading:Math.atan2(sign*(b.x-a.x),sign*(a.z-b.z))};
  };
}

export function march(army,route,t,speed,sign,turnAt) {
  const back=turnAt!==undefined && t>=turnAt;
  const sample=route((back?2*turnAt-t:t)*speed*sign,back?-sign:sign);
  const {x,z,route:points}=sample;
  const p=points.find(p=>Math.hypot(p.x-x,p.z-z)>.002);
  Object.assign(army,{x,z,status:!p?'idle':back?'retreating':'moving',moveOrder:p && points.at(-1),moveRoute:points,
    motion:p && {targetX:p.x,targetZ:p.z,durationMs:Math.hypot(p.x-x,p.z-z)*1000/speed,
      sampledAtEpochMs:Date.now(),route:points,generation:back?2:1}});
  return sample;
}

/** Run actual marker syncs on the nearest campaign road, including the
 * section behind the current position. This also covers tight corners. */
export function sampleColumn(r, scene, center) {
  const { step=0, selected=false, speed=5.8, reverse=false, turnAt, types=['armored-car-l3','medium-tank-l4','infantry-l6'] } = scene.operation;
  const groups=types.map(typeId=>({typeId,count:1,health:1}));
  const route=road(r,center);
  const army={id:'road',ownerCountryId:1,ownerColor:'#30759c',own:true,contact:'visible',battleFronts:[],
    composition:{domain:'land',unitCount:groups.length,health:1,groups}};
  const session={state:{armies:{road:army},relations:{},provinceOwners:{},visionCountryIds:null,
    provinceBuildings:{},diplomacy:{treaties:[]}},serverNow:()=>Date.now(),playerCountryId:1};
  const presenter=createArmyPresentation(session,r,{
    selectedArmyIds:new Set(selected?['road']:[]),selectedProvinceId:null},{},()=>{});
  const time=r.elapsed,now=Date.now;
  const sign=reverse?-1:1;
  let sample;
  try {
    for(let i=-26;i<=0;i++){
      const t=step+i*.2;
      r.elapsed=time+i*.2;
      Date.now=()=>1748782800000+1000*t;
      sample=march(army,route,t,speed,sign,turnAt);
      presenter.syncArmyMarkers();
    }
    presenter.renderFrame();
  } finally { r.elapsed=time; Date.now=now; }
  return { ...sample, presentation:presenter };
}
