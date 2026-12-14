import { Sculpt, type V, type Belt, mix, plus, sub, sides, TAU } from './sculpt';
import { P } from './paints';

export interface Running {
  width: number;
  length: number;
  height: number;
  belt: number;
  wheels: number;
  rise: number;
  paint: number;
}

/** Round each corner of the track silhouette, then space individual
 * shoes by arc length. Moving one whole number of links returns exactly
 * to the same shape when the walk clip loops. */
function loop(spec: Running) {
  const {length,height,rise,wheels}=spec;
  const z=length*.5-.056;
  const h=height-.038, b=.069;
  const path=[
    [-z+.174,h],[-z+.847,h-.021],[0,h-.076],[z-.821,h-.021],[z-.179,h],
    [z-.008,h-.112],[z,h-.351],[z-.138,h-.571],[z-.36-rise,b],[.01,b],[-z+.37+rise*.69,b],
    [-z+.126,h-.552],[-z,h-.319],[-z,h-.109],
  ].map(([z,y]): V=>[0,y,z]);
  const points: V[]=[];
  for(let i=0;i<path.length;i++){
    const p=path[i],a=mix(p,path[(i+path.length-1)%path.length],.5),b=mix(p,path[(i+1)%path.length],.5);
    for(let k=0;k<8;k++) points.push(mix(mix(a,p,k/8),mix(p,b,k/8),k/8));
  }
  points.push(points[0]);
  const lengths=points.map(()=>0);
  for(let i=1;i<points.length;i++) lengths[i]=lengths[i-1]+Math.hypot(...sub(points[i],points[i-1]));
  const distance=lengths[lengths.length-1];
  const links=2*Math.round(distance/(spec.width>3.1?.258:.211)*.5);
  const step=distance/links;
  const at=(index:number):V=>{
    const d=((index%links+links)%links)*step;
    let left=0,right=points.length-1;
    while(right-left>1) {
      const cursor=(right+left)>>1;
      if(d<lengths[cursor]) right=cursor;
      else left=cursor;
    }
    return mix(points[left],points[right],(d-lengths[left])/(lengths[right]-lengths[left]));
  };
  const sample=(index:number)=>{
    const a=at(index-.5), b=at(index+.5);
    return { point:mix(a,b,.5),pitch:Math.atan2(a[1]-b[1],b[2]-a[2]) };
  };
  const span=length-1.11-rise*1.52;
  const advance=Math.max(5,Math.round(Math.min(height*.377,span/wheels*.461)*TAU/step));
  return {belt:{sample,links,advance} as Belt, step,span,stride:advance*step};
}

function roller(m:Sculpt,x:number,y:number,z:number,r:number,w:number,paint:number,toothed=false) {
  const s=Math.sign(x);
  const at=(d:number,t=0,q=0):V=>[x+s*d*w,y+r*q*Math.cos(t),z+r*q*Math.sin(t)];
  const n=m.n(13,8,6);
  m.rod(at(-.367),at(.375),r,P.tyre,n);
  m.rod(at(.373),at(.411),r*.839,paint,n);
  if(!m.mid) return;
  m.rod(at(.411),at(.438),r*.676,P.undercoat,n,r*.511);
  m.rod(at(.436),at(.481),r*.314,paint,8);
  m.rod(at(.478),at(.503),r*.161,P.steel,6);
  if (!m.fine) return;
  for(let i=0;i<8;i++) {
    const t=TAU*i/8;
    if(toothed) m.beam(at(.318,t,.693),at(.441,t,.888),r*.193,r*.125,P.worn);
    m.rod(at(.418,t,.471),at(.449,t,.471),r*.069,toothed?P.steel:P.iron,5);
  }
}

export function runningTracks(m:Sculpt,spec:Running) {
  const {width,length,height,belt:w,wheels,paint}=spec;
  const half=(width-w)*.5;
  const {belt,step,span,stride}=loop(spec);
  m.stride=stride;
  m.belt=belt;
  const origin:V=[0,height*.52,0];
  const radius=stride/TAU;
  for(let i=0;i<wheels;i++) {
    const z=span*((i+.5)/wheels-.5);
    const y=.126+radius;
    m.joint('Axle.'+i,[0,y,z],()=>{
      for(const s of sides) roller(m,half*s,y,z,radius,w,paint);
    });
    if(m.mid) for(const s of sides) {
      const x=(half-w*.263)*s;
      m.beam([x,y,z],[x,y+.311,z+.178],.133,.096,P.iron);
    }
  }
  for(const end of sides) {
    const z=end*(length*.5-.449), y=height-.491;
    m.joint('Axle.end'+end,[0,y,z],()=>{
      for (const s of sides) roller(m,half*s,y,z,Math.min(.362,height*.31),w,P.iron,true);
    });
  }
  for(const s of sides) {
    const x=half*s;
    // Continuous recessed carcass behind the linked shoes.
    const n=m.n(32,23,11);
    for(let i=0;i<n;i++) {
      const a=belt.sample((i+.5)*belt.links/n).point;
      const b=belt.sample((i+1.5)*belt.links/n).point;
      const section=(p:V,d:number,inset:number)=>plus(mix(p,origin,inset),[x+w*d,0,0]);
      const row=(p:V):V[]=>[section(p,-.45,.024),section(p,.45,.024),section(p,.45,.129),section(p,-.45,.129)];
      m.skin([row(b),row(a)],P.iron,false,false);
    }
    m.box([x*.841,height*.531,0],[w*.362,height*.52,length*.81],P.soot);
  }
  for(let i=0;i<belt.links;i++) {
    const {point,pitch}=belt.sample(i);
    m.joint('Link.'+i,point,()=>{
      if(!m.fine) return;
      m.place(point,[pitch,0,0],()=>{
        for (const s of sides) {
          const x=s*half;
          m.box([x,0,0],[w,.111,step*.943],P.tread);
          m.box([x,.061,0],[w*.966,.032,step*.251],P.steel);
          m.box([x+s*w*.49,-.014,0],[.039,.078,step*.453],P.iron);
        }
      });
    });
  }
}
