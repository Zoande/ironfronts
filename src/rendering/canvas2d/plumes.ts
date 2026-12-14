import { EFFECT_KIND as FX } from '../combat-effects';
import { createRaster, type MapView } from './map-view';

const palettes = {
  smoke: ['#373932ef','#64635fde','#8d8874aa','#bbb6aa00'],
  dust: ['#856342bb','#ae8f64d0','#dcc29890','#ded1ac00'],
  spray: ['#fffdf9ff','#ebfcfbf2','#a5d6e5bb','#79aec300'],
  flame: ['#ffffedff','#ffdf77ff','#fb7321d1','#f85d0900'],
  ash: ['#2d261dee','#403225ba','#4a4134a6','#554b3b00'],
  flash: ['#ffffffff','#fff2abff','#ffaf3d9d','#ffac2600'],
} as const;
type Plume = keyof typeof palettes;
const stamps = new Map<Plume, HTMLCanvasElement>();

/** One shared bank of soft sprites. Edge clumps are fixed in the texture,
 * so frame rate and camera movement do not re-seed the smoke. */
export function plume(type:Plume) {
  const cached=stamps.get(type);
  if(cached)return cached;
  const ctx=createRaster(128,128);
  const flash=type==='flash';
  for(let i=0;i<(flash?1:13);i++){
    const d=i ? 28+9*Math.sin(i*28.26) : 0;
    const x=64+Math.sin(i*2.4)*d, y=64+Math.cos(i*2.4)*d;
    const radius=i ? 20+7*Math.cos(i*9.336) : flash?64:52;
    const color=ctx.createRadialGradient(x,y,0,x,y,radius);
    palettes[type].forEach((value,k)=>color.addColorStop([0,.27,.54,1][k],value));
    ctx.globalAlpha=i?.46:1;
    ctx.fillStyle=color;
    ctx.fillRect(x-radius,y-radius,2*radius,2*radius);
  }
  stamps.set(type,ctx.canvas);
  return ctx.canvas;
}

function cloud(ctx:CanvasRenderingContext2D,type:Plume,x:number,y:number,r:number,a:number) {
  if(a<.003)return;
  ctx.globalAlpha=Math.min(1,a);
  ctx.drawImage(plume(type),x-r,y-r,2*r,2*r);
}
function ring(ctx:CanvasRenderingContext2D,r:number,a:number,color:string,w:number) {
  if(a<.003 || r<.1)return;
  ctx.globalAlpha=Math.min(1,a);
  ctx.lineWidth=w;
  ctx.strokeStyle=color;
  ctx.beginPath();
  ctx.arc(0,0,r,0,Math.PI*2);
  ctx.stroke();
}
export function breakUp(ctx:CanvasRenderingContext2D,x:number,y:number,r:number,age:number,seed:number,quiet=false) {
  ctx.save();
  ctx.translate(x,y);
  if (quiet) {
    ctx.globalAlpha=1-age;
    const half=Math.min(13,r*.63);
    ctx.beginPath();
    ctx.moveTo(-half,-half);ctx.lineTo(half,half);
    ctx.moveTo(-half,half);ctx.lineTo(half,-half);
    ctx.strokeStyle='#301817';ctx.lineWidth=5;ctx.stroke();
    ctx.strokeStyle='#ec936d';ctx.lineWidth=2;ctx.stroke();
    ctx.restore();
    return;
  }
  const flash=Math.max(0,1-1.6*age);
  ring(ctx,r*(.58+1.6*age),flash*.76,'#fcdaa2',1.8);
  for(let i=0;i<6;i++) {
    const d=age*r*1.52;
    const angle=i*2.4+seed;
    const x=Math.cos(angle)*d,y=Math.sin(angle)*d;
    cloud(ctx,'smoke',x+.31*d,y-.46*d,r*(.51+age*.88),(1-age)*.85);
    cloud(ctx,'flame',x,y,r*(.49+i*.057),flash*.83);
  }
  cloud(ctx,'flash',0,0,r*1.28,flash*flash);
  ctx.restore();
}

export function paintExchange(ctx:CanvasRenderingContext2D,view:MapView,data:Float32Array,i:number,
  x:number,z:number,now:number) {
  const kind=data[i+2], age=data[i+3], seed=data[i+4], intensity=data[i+6];
  const dir=data[i+7], travel=data[i+9];
  const shot=kind===FX.tracer || kind===FX.projectile || kind===FX.falling;
  const size=Math.max(2.4,Math.min(126,data[i+11]*view.scale || 8*data[i+5]));
  const distance=dir>-900 ? age*(shot ? travel : kind===FX.debris ? data[i+11]?travel:58 : 0) : 0;
  const dx=Math.cos(dir), dz=Math.sin(dir);
  const [px,py]=view.point(x+dx*distance,z+dz*distance);
  const pad=kind===FX.vapor ? travel*view.scale+size : 18+size*2;
  if (px<-pad || py<-pad || px>view.width+pad || py>view.height+pad) return;
  const fade=(1-age)*intensity;
  ctx.save();
  ctx.translate(px,py);
  ctx.globalAlpha=Math.min(1,Math.max(0,fade));
  if(kind===FX.hitCue) {
    ctx.setLineDash([12.53,3.18]);
    ctx.rotate(.16);
    const a=1-Math.max(0,age-.55)/.45;
    ring(ctx,10,a,'#30241c',4);
    ring(ctx,10,a,'#f9c974',2);
  } else if(kind===FX.battleMarker) {
    ring(ctx,9+Math.sin(now*7)*1.5,.87,'#ffb585',1.7);
    ctx.beginPath();
    ctx.moveTo(-4,-4); ctx.lineTo(4,4);
    ctx.moveTo(-4,4); ctx.lineTo(4,-4);
    ctx.stroke();
  } else if((shot || kind===FX.vapor) && dir>-900) {
    const [ex,ey]=view.point(x+dx*(distance+1),z+dz*(distance+1));
    ctx.rotate(Math.atan2(ey-py,ex-px));
    const scale=Math.hypot(ex-px,ey-py);
    const vapor=kind===FX.vapor;
    const length=vapor?travel*scale:Math.max(4,Math.min(64,travel*scale*.12));
    ctx.lineCap='round';
    ctx.strokeStyle=vapor?'#dcebf0':'#ffb554';
    ctx.lineWidth=vapor?Math.max(.92,Math.min(4,size*(.58+age))):kind===FX.projectile?2:1.24;
    if(vapor)ctx.globalAlpha*=.48;
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.lineTo(vapor?length:-length,0);
    ctx.stroke();
    if(kind===FX.falling) {
      ctx.fillStyle='#24282b';
      ctx.fillRect(-size*.66,-size*.21,size, .42*size);
      ctx.fillStyle='#d2bc75';
      ctx.fillRect(-size*.46,-size*.21,.19*size,.42*size);
    } else if(!vapor)cloud(ctx,'flash',0,0,Math.max(2.8,size*.67),.87*intensity);
  } else if(kind===FX.ripple) {
    ring(ctx,size*(.27+age*.73),.52*fade,'#c7eaea',Math.max(1,size*.043));
    ring(ctx,size*(.18+age*.62),.44*fade,'#73bcce',Math.max(.6,size*.11));
  } else if(kind===FX.splash) {
    for(let n=0;n<7;n++) {
      const t=2.4*n+seed*3;
      const d=(.2+.63*age)*size*(.6+.38*Math.cos(n*16));
      cloud(ctx,'spray',d*Math.cos(t),d*Math.sin(t),size*(.22+.25*age),fade);
    }
    cloud(ctx,'spray',0,0,size*.68,fade);
  } else if(kind===FX.debris) {
    ctx.rotate(age*6+seed*15);
    ctx.fillStyle='#3c3123';
    ctx.fillRect(-size*.65,-size*.26,size*1.3,size*.54);
  } else if(kind===FX.dust || kind===FX.smoke) {
    const smoke=kind===FX.smoke;
    ctx.translate(age*size*(.26+seed*.5),-age*size*(smoke?.71:.26));
    ctx.rotate(seed*8+age*(seed-.5)*1.21);
    cloud(ctx,smoke?'smoke':'dust',0,0,size*(.32+.94*age),.79*fade);
  } else if(kind===FX.ash) {
    ctx.rotate(seed*6.28);
    cloud(ctx,'ash',0,0,size,Math.min(1,fade*3)*.84);
    cloud(ctx,'flame',size*.18,-size*.31,size*.3,.47*fade);
  } else {
    ctx.rotate(seed*11);
    if(kind===FX.impact || kind===FX.explosion) {
      ring(ctx,size*(.17+.93*age),fade*.64,'#ffcf88',Math.max(1,size*.039));
      cloud(ctx,'flame',0,0,size*(.45+age*.45),intensity*(1-age*age));
      for(let j=0;j<8;j++){
        const d=(.18+.74*age)*size*(.63+.32*Math.sin(j*27.13));
        cloud(ctx,'flame',d*Math.cos(j*2.4),d*Math.sin(j*2.4),size*.33,fade);
      }
    }
    cloud(ctx,'flash',0,0,size*(.74+.45*age),fade);
  }
  ctx.restore();
}
