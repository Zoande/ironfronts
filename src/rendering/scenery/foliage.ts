import { FOLIAGE_SIZE, SPRAY_FLAG } from '../../shaders/foliage';

/** Four hand-shaped sprays in a single coverage atlas. The red channel is
 * local light, green shifts the hue, blue marks twigs and alpha is coverage.
 * Uncovered pixels are all zero, so the filtered data stays premultiplied. */
export const SPRAY = { broad:0, needle:1, palm:2, tassel:3 } as const;
export type Spray = typeof SPRAY[keyof typeof SPRAY];

// Keep the 7-float scenery vertex. Paint occupies the low 6 bits. Sprays
// take the otherwise unused rig range and carry quantised UV coordinates.
export function sprayPaint(id:number, spray:Spray, u:number, v:number): number {
  return SPRAY_FLAG + id + 64 * (spray + 4 * (Math.round(15*u) + 16*Math.round(15*v)));
}

export function sprayUv(code:number) {
  const packed=(code-SPRAY_FLAG)>>6;
  return { u:(packed&1)*.5 + ((packed>>2)&15)/30, v:((packed>>1)&1)*.5 + ((packed>>6)&15)/30 };
}

const atlases: Uint8Array<ArrayBuffer>[] = [];
export function foliageAtlas(meadow=false): Uint8Array<ArrayBuffer> {
  const index=Number(meadow);
  return atlases[index] ??= paintFoliage(meadow);
}

function paintFoliage(meadow: boolean) {
  const pixels=new Uint8Array(FOLIAGE_SIZE*FOLIAGE_SIZE*4);
  const half=FOLIAGE_SIZE/2;
  let seed=119801;
  const random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
  let style: Spray = SPRAY.broad;

  // A tapered, creased stroke in a 256-square tile. V=0 is the branch
  // socket, V=1 the outer edge, so any tree can turn a spray toward light.
  const stroke=(x:number,y:number,ex:number,ey:number,width:number,
    light:number,hue:number,wood=false)=>{
    const dx=ex-x, dy=ey-y, length=Math.max(.5,Math.hypot(dx,dy));
    const a=dx/length,b=dy/length,span=Math.ceil(length);
    const tileX=(style&1)*half,tileY=(style>>1)*half;
    for(let i=0;i<=span;i++){
      const t=i/span;
      const r=width*(wood?1-.6*t:.13+.87*Math.sqrt(4*t*(1-t)));
      for(let j=-Math.ceil(r);j<=r;j++){
        const X=Math.round(x+t*dx-b*j),Y=Math.round(y+t*dy+a*j);
        if(X<5 || X>=half-5 || Y<5 || Y>=half-5)continue;
        const k=4*((Y+tileY)*FOLIAGE_SIZE+X+tileX);
        const lum=light+(wood?0:.18*t-.12*(j<0?1:0)+.064*(j===0?1:0));
        pixels[k]=Math.max(1,Math.min(255,Math.round(lum*255)));
        pixels[k+1]=Math.round(255*hue);
        pixels[k+2]=wood?255:0;
        pixels[k+3]=255;
      }
    }
  };


  // A second atlas of small plants. Tangled grass, ripe wheat, poppies
  // and a bushy field boundary, all rooted along the lower edge. The blue
  // channel is the flower or ear so that petals can change by meadow.
  if (meadow) {
    for (const tile of [0,1,2,3] as const) {
      style=tile;
      const bush=tile===3, cereal=tile===1;
      for(let i=0;i<(bush?42:cereal?38:29);i++){
        const x=23+random()*210;
        const l=222*(1-Math.pow(Math.abs(x-128)/129,2)*.74);
        const y=l*(cereal?.34+.66*random():.19+.78*random());
        const drift=(random()-.5)*(cereal?21:76);
        const y1=y*.67;
        const hue=.04+random()*.91;
        const lift=.12+random()*.46;
        const w=cereal?1.32:1.25+random()*1.5;
        stroke(x,4,x+drift*.29,y1,w,lift*.76,hue);
        stroke(x+drift*.29,y1,x+drift,y,w*.75,lift+.13,hue);
        for(let j=0;j<(bush?11:2);j++){
          const side=(j%2?1:-1), t=.21+random()*(bush?.78:.5);
          const sx=x+t*t*drift, sy=t*y;
          stroke(sx,sy,sx+side*(4+random()*17),sy+(bush?4+random()*17:8+random()*31),
            bush?3.62+random()*3.43:2.17,lift+t*.28,hue);
        }
        if(cereal){
          stroke(x+drift*.92,y-18,x+drift*1.14,y+3,2.4,.51+random()*.44,hue,true);
        } else if(tile===2 && random()<.16){
          for(let petal=0;petal<5;petal++){
            const angle=petal*1.25664;
            stroke(x+drift,y,x+drift+Math.cos(angle)*9,y+Math.sin(angle)*7,4.4,.77,hue,true);
          }
          stroke(x+drift-1,y,x+drift+1,y+1,2.8,.19,hue,true);
        }
      }
    }
    return pixels;
  }

  function branch(x:number,y:number,length:number,angle:number,depth:number,scale:number) {
    const endX=x+length*Math.sin(angle),endY=y+length*Math.cos(angle);
    stroke(x,y,endX,endY,depth*.76+.47,.34,.25,true);
    if(depth>0) {
      for(let i=-1;i<=1;i++){
        const f=i===0?.97:.48+.42*random();
        branch(x+(endX-x)*f,y+(endY-y)*f,length*(.59+.22*random()),
          angle*(i?.7:.84)+i*(.43+.58*random())+(random()-.5)*.51,depth-1,scale);
      }
    } else {
      const hue=.11+.87*random();
      for(let j=0;j<8;j++){
        const r=scale*(3+19*Math.sqrt(random()));
        const t=angle+2.4*j;
        const u=endX+Math.cos(t)*r,v=endY+Math.sin(t)*r;
        const tilt=angle+(random()-.5)*2.8;
        const l=scale*(7.6+random()*9.92);
        stroke(u,v,u+Math.sin(tilt)*l,v+Math.cos(tilt)*l,scale*(1.46+random()*2.48),
          .28+random()*.4+.16*v/256,hue);
      }
    }
  }

  branch(128,8,66,.058,3,1.04);
  branch(126,28,51,-.56,3,.82);
  branch(129,28,52,.59,3,.93);
  branch(135,45,63,.19,3,1);
  branch(132,15,51,.18,2,.81);

  style=SPRAY.needle;
  stroke(129,9,123,246,3.8,.33,.31,true);
  for(let j=0;j<23;j++){
    const t=j/24;
    const side=j%2===0?1:-1;
    const x=128-5*t, y=15+t*216;
    const l=(98-78*t)*(.69+.44*random());
    const dx=side*l*(.76+random()*.17),dy=l*(.25+.41*random());
    stroke(x,y,x+dx,y+dy,1.59,.41,.31,true);
    for(let k=0;k<37;k++){
      const f=k/37, a=(k%2?1:-1)*(.22+.89*random());
      const u=x+dx*f,v=y+dy*f;
      const len=(21+random()*11)*(1-.36*f);
      stroke(u,v,u+len*side*Math.cos(a+.6),v+len*Math.sin(a+.6),1.2+random()*1.34,
        .26+random()*.32+.19*f,.32+.43*random());
    }
  }
  for(let i=0;i<115;i++){
    const t=random(),x=128-4*t, y=22+t*199;
    stroke(x,y,x+37*(random()-.5),y+15+random()*14,1.85,.45+.37*random(),.4+.5*random());
  }

  style=SPRAY.palm;
  stroke(128,7,128,247,4.6,.64,.83);
  for(const s of [-1,1]){
    for(let i=0;i<34;i++){
      const t=i/34;
      const y=8+t*222;
      const reach=(.86+.15*random())*115*Math.pow(Math.sin(Math.PI*(t+.06)*.93),.76);
      if(random()<.087)continue;
      const rise=15+(1-t)*25*random();
      stroke(128,y,128+s*reach,y+rise,1.94+random()*2.16,.45+random()*.39,.56+random()*.37);
    }
  }

  style=SPRAY.tassel;
  for(let i=0;i<21;i++){
    const base=116+random()*24, reach=202*(i/20-.5);
    const len=139+random()*93, bow=(random()-.5)*41;
    const hue=.38+.61*random();
    for(let j=0;j<14;j++){
      const t=j/14, x=base+reach*t+bow*Math.sin(t*Math.PI), y=8+len*t;
      const u=base+reach*(t+1/14)+bow*Math.sin((t+1/14)*Math.PI);
      stroke(x,y,u,y+len/14,1.1,.38,hue);
      for(const s of [-1,1]){
        stroke(x,y,x+(u-x)+s*(9+random()*7),y+21+random()*11,2.1+random()*2,.29+.39*random()+t*.17,hue);
      }
    }
  }
  return pixels;
}
