import { SPRAY, sprayPaint, type Spray } from './foliage';
import type { Flora } from '../../../unit-art/scene/catalog';
import { M } from '../../shaders/scenery-materials';
import { Kit, type Lod, type Point, TAU, plus, seeded } from './kit';

const polar = (t: number, r: number, y: number): Point => [Math.cos(t) * r, y, Math.sin(t) * r];

/** Branch sprays keep their physical attachment and shading as the camera
 * orbits. Both sides use one set of vertices. Their normals describe the
 * outer surface of a crown, independent of the plane of an individual leaf. */
function spray(b: Kit, seed: Point, angle: number, reach: number, rise: number, width: number,
  paint: number, style: Spray, arc = 0, lean = 0, light = .58) {
  const count = arc === 0 ? 1 : style === SPRAY.palm ? 3 : 2;
  for(let j=0;j<=count;j++) {
    const v=j/count;
    const axis=angle+lean*(v-.5);
    const mid=plus(seed, polar(axis, reach*v,rise*v+arc*4*v*(1-v)));
    for(let k=0;k<2;k++){
      const s=k*2-1;
      const edge=plus(mid, polar(axis+TAU*.25,s*width*.5,s*width*.068*Math.cos(angle+v*1.73)));
      const normal=polar(axis+s*.61, .52+.44*v, light+v*.45);
      const n=b.vertex(edge,normal,sprayPaint(paint,style,k,v));
      if(k===1 && j>0) b.indices.push(n-3,n-1,n,n-3,n,n-2, n,n-1,n-3,n-2,n,n-3);
    }
  }
}

export function floraMesh(species: Flora, lod: Lod) {
  const b = new Kit(lod);
  const random = seeded(0x2a03 + species.charCodeAt(0) * 594 + species.length * 19);
  const broad = (height: number, spread: number, branches: number, leaf: number, trunk: number,
    habit: 'round' | 'pendulous' | 'flat' | 'slender') => {
    const flat = habit === 'flat', slender=habit==='slender', fall=habit==='pendulous';
    const fork: Point = [0.09, height * (flat ? .53 : slender ? .22 : .32), 0.06];
    const spire = height * (flat ? .82 : slender ? .66 : .7);
    const style=leaf===M.needle ? SPRAY.needle : SPRAY.broad;
    const top: Point = [-.12,spire,.14];
    if (b.far) {
      b.oval([0, spire, 0], [spread, height - spire, spread * 0.95], leaf, 5, 2, 0.28);
      if(flat) b.rod([0,-.55,0],top,height*.044,trunk,3,.064,false);
      return;
    }
    const thick=height*(slender?.026:flat?.034:.041);
    b.rod([0,-.56,0],fork,thick,trunk,b.fine?6:4,thick*.68,false);
    b.rod(fork,top,thick*.76,trunk,b.fine?5:3,.058,false);
    // Close crowns are open, including the centre. Leave a small knot
    // inside the cheaper distant tree to keep coverage across the LOD.
    if(!b.fine)b.oval(top, [spread*.52,(height-spire)*.67,spread*.49],leaf,5,2,.36);
    const shoots=b.fine ? 9 : 3;
    for(let i=0;i<shoots;i++) {
      const t=i*2.39;
      const radius=spread*(slender?.47:.73);
      const offset=polar(t,radius*.04,-(height-spire)*.36);
      spray(b,plus(top,offset),t,radius*(.3+.75*random()),(height-spire)*(1.12+.32*random()),
        spread*(slender?1.12:.72),leaf,style,0,.24,.81);
    }
    const count=b.fine?branches:slender?4:5;
    for(let i=0;i<count;i++) {
      const t=i*2.4+(random()-.5)*.51;
      const r=spread*(.43+.33*random());
      const rel=slender?i/count-.53:random()-.59;
      const y=spire+rel*height*(flat?.14:slender?.52:.32);
      const elbow=polar(t+.27,r*.59,fork[1]+(y-fork[1])*.48);
      const crown=polar(t,r,y);
      if(b.fine) {
        b.rod(fork,elbow,thick*.55,trunk,3,thick*.32,false);
        b.rod(elbow,crown,thick*.35,trunk,3,.028,false);
        const limb=plus(elbow,polar(t-.96,r*.49,(y-elbow[1])*.59));
        b.rod(elbow,limb,thick*.19,trunk,3,.014,false);
        spray(b,limb,t-.87,spread*.52,height*(slender?.17:.11),spread*.57,leaf,style);
      }
      const lobe=spread*(.32+.14*random());
      const ry=height*(fall?.214:slender?.185:flat?.087:.166);
      const shade=random()>.79 && leaf===M.leaves?M.lightLeaf:leaf;
      const socket=plus(crown,polar(t,-lobe*.28,-ry*.29));
      if (b.fine) {
        const inner=polar(t-.21,r*.56,y-ry*.63);
        spray(b,inner,t+.39,lobe*1.12,ry*1.5,lobe*1.77,leaf,style,0,.31,.51);
      } else if (i%2===0 || flat) {
        b.oval(crown,[lobe*.55,ry*.48,lobe*.53],shade,b.fine?5:4,2,.52,37+i);
      }
      for(let j=0;j<(b.fine?3:2);j++){
        const angle=t+(j===0?-.79:j===1?.71:j===2?.25:-.23);
        const size=.84+random()*.29;
        const up=(j===2?-.51:j===0?1.61:.81)+(random()-.5)*1.02;
        const tilt=slender?Math.abs(up)+.23:up;
        const shape=slender?1.14:j===0?.97:1.37;
        spray(b,socket,angle,lobe*shape*size,ry*tilt,lobe*(b.fine?1.66:1.93),shade,style,0,.14,j===2?.26:.67);
      }
      if(fall){
        for(const side of (b.fine?[-1,0,1]:[0])){
          const edge=plus(crown,polar(t+side*.91,lobe*.56,ry*.4));
          spray(b,edge,t+side*.35,lobe*.48,-ry*(2.08+random()*.58),lobe*.99,leaf,SPRAY.tassel,-.11,.36,.25);
        }
      }
    }
    if (!b.fine) return;
    for (let i=0;i<5;i++) {
      b.rod([0,.31,0],polar(i*1.26,thick*2.4,-.17),thick*.58,trunk,3,.046,false);
    }
    if(trunk===M.chalk){
      for(let i=0;i<6;i++)b.post(.038*i/5,.22+fork[1]*i*.14,.021*i/5,thick*(.99-i*.038),
        .019+random()*.059,M.bark,5,thick*.85);
    }
  };

  const conifer=(height:number,radius:number,leaf:number,branches:number,droop:number)=>{
    const top: Point=[.13,height*.975,-.09];
    b.rod([0,-.62,0],top,.184,M.bark,b.fine?6:3,.041,false);
    const levels=b.far?2:b.fine?branches:4;
    for(let i=0;i<levels;i++) {
      const f=i/levels;
      const y=(.19+f*.79)*height;
      const rise=Math.min(height-y,height*(.14+.62/levels));
      const r=radius*(1-f*.87);
      const base:Point=[.13*f,y,-.09*f];
      const n=b.far?5:b.fine?6:5;
      const reach=b.far?1:.52;
      const pole=plus(base,[0,rise,0]);
      const phase=i*2.77;
      for(let j=0;j<n;j++){
        const theta=phase+j/n*TAU;
        const rim=(angle:number)=>plus(base,polar(angle,r*reach,Math.sin(angle*5.4)*.105));
        if(!b.fine)b.face([rim(theta),rim(theta+TAU/n),pole],leaf,polar(theta,1,.32));
        if(b.far) continue;
        const l=r*(.86+.25*random());
        const start=plus(base,[0,rise*.55,0]);
        const end=plus(base,polar(theta,l,-droop*(.62+random()*.7)));
        const tip=plus(start,polar(theta,l*.28,-rise*.19));
        const up=end[1]-start[1];
        const shade=leaf===M.needle && random()>.7?M.bluePine:leaf;
        if(b.fine) {
          spray(b,start,theta,l*1.16,up,r*.92,shade,SPRAY.needle,.143,0,.71);
          spray(b,tip,theta+.52,l*.78,up*.43,r*.68,leaf,SPRAY.needle,0,.09,.47);
        } else spray(b,start,theta,l*1.15,up,r*1.16,leaf,SPRAY.needle);
      }
    }
  };

  const palm=()=>{
    const head:Point=[.69,5.35,-.14];
    let last:Point=[0,-.55,0];
    const steps=b.fine?12:2;
    for(let i=1;i<=steps;i++){
      const t=i/steps;
      const end:Point=[.69*t*t,5.9*t-.55,-.14*t];
      b.rod(last,end,.216-t*.076,i%2?M.bark:M.oak,b.fine?5:3,.188-t*.083,false);
      last=end;
    }
    const leaves=b.fine?14:b.far?7:9;
    for(let j=0;j<leaves;j++){
      const angle=j*2.4,reach=1.94+.74*random(),rise=random()*1.7-1.42;
      const paint=M.frond;
      if(b.far){
        b.face([plus(head,polar(angle+TAU*.25,.44,0)),plus(head,polar(angle+TAU*.25,-.44,0)),
          plus(head,polar(angle,reach,rise+.44))],paint,[0,1,0]);
      } else {
        spray(b,head,angle,reach,rise,.98,paint,SPRAY.palm,b.fine?.97:0,.136,.75);
        if(b.fine && j<5)b.oval(plus(head,polar(angle,.23,-.12)),[.17,.21,.17],M.wood,5,2);
      }
    }
  };

  switch (species) {
    case 'oak': broad(5.85, 2.52, 9, M.leaves, M.bark, 'round'); break;
    case 'birch': broad(5.7, 1.75, 7, M.lightLeaf, M.chalk, 'slender'); break;
    case 'fir': conifer(7.78, 1.84, M.needle, 8, 0.39); break;
    case 'spruce': conifer(6.45, 2.03, M.bluePine, 6, 0.21); break;
    case 'umbrellaPine': broad(6.01, 2.83, 8, M.needle, M.bark, 'flat'); break;
    case 'cypress': broad(6.9, 0.91, 6, M.needle, M.bark, 'slender'); break;
    case 'poplar': broad(7.1, 1.25, 6, M.lightLeaf, M.chalk, 'slender'); break;
    case 'willow': broad(5.4, 2.65, 10, M.olive, M.bark, 'pendulous'); break;
    case 'rainTree': broad(7.85, 3.78, 11, M.leaves, M.bark, 'flat'); break;
    case 'palm': palm(); break;
    case 'orchard': {
      broad(3.12, 1.58, 6, M.olive, M.bark, 'round');
      if (b.fine) for (let i = 0; i < 12; i++) {
        b.oval(polar(i * 2.4, 1.14, 1.75 + random() * 0.82), [0.10, 0.09, 0.11], M.brass, 4, 2);
      }
      break;
    }
    case 'juniper':
    case 'hedge': {
      const row = species === 'hedge';
      const n = b.far ? 1 : b.fine ? 7 : 3;
      for (let i = 0; i < n; i++) {
        const p: Point = row ? [(i / n - 0.5) * 4.9, 0.4 + random() * 0.27, 0] : polar(i * 2.4, random() * 0.79, 0.33);
        const high=.54+random()*.39,paint=i%3?M.olive:M.leaves;
        if(!b.fine)b.oval(p, [row ? 3.3/n+.24 : .65, high, .58],paint,5,2,.46,22+i);
        if(b.medium)for(let k=0;k<(b.fine?5:2);k++){
          spray(b,plus(p,[0,-.39,0]),i*3.82+k*2.4,.86,high*1.92,1.65,paint,row?SPRAY.broad:SPRAY.needle);
        }
      }
      break;
    }
    case 'outcrop': {
      const count = b.fine ? 7 : b.far ? 1 : 3;
      for (let i = 0; i < count; i++) {
        const r = 1.5 / (1 + 0.48 * i);
        const p = polar(2.4 * i, i ? 1.26 + random() * 0.82 : 0, 0.11);
        b.oval(p, [r * 1.15, r * (0.85 + random() * 0.41), r * 0.89], i % 3 ? M.granite : M.block,
          b.fine ? 7 : 5, b.fine ? 3 : 2, 0.69, 15 + i);
      }
      break;
    }
    case 'reeds':
    case 'grass': {
      const reed = species === 'reeds';
      if(b.fine)for(let i=0;i<4;i++){
        spray(b,polar(2.4*i,.38,-.16),2.4*i,.25,reed?1.46:.82,.86,M.moss,SPRAY.tassel);
      }
      for (let i = 0; i < (b.fine ? 47 : b.far ? 3 : 14); i++) {
        const t = i * 2.4;
        const p = polar(t, 0.92 * Math.sqrt(random()), -0.09);
        const h = (reed ? 1.34 : 0.65) * (0.6 + random() * 0.69);
        const blade = [p, plus(p, polar(t + 1.57, b.fine ? 0.08 : 0.23, 0)), plus(p, polar(t, h * 0.32, h))];
        b.face(blade, i % 5 ? M.moss : M.straw);
        b.face(blade.slice().reverse(), M.undergrowth);
      }
    }
  }
  return b.finish();
}
