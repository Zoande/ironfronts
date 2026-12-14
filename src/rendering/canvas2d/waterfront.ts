import { SUPPORT } from '../../shaders/actor-support';
import { displayedYaw } from '../exchange-pose';
import { createRaster, type MapView } from './map-view';

const ease = (v: number) => {
  const t = Math.max(0, Math.min(1, v));
  return t*t*(3-2*t);
};

let flecks:HTMLCanvasElement|undefined;
function wakeTexture() {
  if(flecks) return flecks;
  const ctx=createRaster(128,576);
  const image=ctx.createImageData(128,576);
  const hash=(x:number,z:number)=>{
    const h=Math.imul(x,0x3569c733)^Math.imul(z,0x4738ca9d);
    return Math.imul(h^(h>>>16),0x6fd711af)/2147483648;
  };
  const noise=(x:number,z:number,k:number)=>{
    const i=Math.floor(x/k), j=Math.floor(z/k), c=512/k;
    const u=ease(x/k-i), v=ease(z/k-j);
    const row=(n:number)=>hash(i,n%c)*(1-u)+hash(i+1,n%c)*u;
    return row(j)*(1-v)+row(j+1)*v;
  };
  for(let z=0;z<576;z++)for(let x=0;x<128;x++){
    const i=(128*z+x)*4;
    const eddy=noise(x,z,16)*.46+noise(x,z,8)*.21+noise(x,z,4)*.24+noise(x,z,2)*.24+hash(x,z%512)*.35;
    const off=(x-64)/64-.19*noise(81,z,32)-.13*eddy;
    const profile=Math.exp(-21*off*off)*.53+Math.exp(-5*off*off)*.47;
    const air=ease(eddy+.27+profile*.32);
    image.data[i]=158+88*air;
    image.data[i+1]=211+40*air;
    image.data[i+2]=219+29*air;
    image.data[i+3]=255*Math.min(1,profile*(.29+1.32*air));
  }
  ctx.putImageData(image,0,0);
  flecks=ctx.canvas;
  return flecks;
}

/** Use the same two stern samples and keel tangent as the swept GPU wake.
 * Draw in local metres before the hull. The foam disappears with its owner. */
export function paintWash(ctx:CanvasRenderingContext2D, poses:Float32Array, o:number, t:number, now:number) {
  const beam=poses[o+1], half=poses[o+2], strength=poses[o+3];
  if (!strength || half<.1) return;
  const control = (k:number) => (poses[o+4+k]*(1-t)+poses[o+8+k]*t)*half;
  const x=control(2), z=control(3);
  const narrow=poses[o]===SUPPORT.river;
  const x2=narrow ? x*.396 : x*.396*.66+control(0)*.34, z2=half*1.587*.15+control(1)*.85;
  const length=Math.max(.1,Math.hypot(z-z2,x-x2));
  const acrossX=(z-z2)/length, acrossZ=(x2-x)/length;
  ctx.save();
  const alpha=ctx.globalAlpha*strength;
  const foam=wakeTexture();
  for(const side of [-1,0,1]) {
    const a=side ? -1.011:.69;
    let lastX=0,lastZ=half*a;
    // Feed the repeating foam texture aft in small strips. Width grows
    // with the distance from the bow while the unsampled tail dissipates.
    const steps=side ? 38:25;
    for(let i=1;i<=steps;i++){
      const along=a+(4.26-a)*i/steps;
      const t=Math.max(0,(along-.25)/4.01), u=1-t;
      const spread=beam*Math.min(1,Math.max(0,(along+1.02)*1.61))+half*(narrow?.019:.173)*(along+1.02);
      const px=3*u*t*t*x2+t*t*t*x+side*spread*(1+(acrossX-1)*t);
      const pz=(t>0 ? half*(u*u*u*.25+3*u*u*t*1.587)+3*u*t*t*z2+t*t*t*z : half*along)
        +side*spread*acrossZ*t;
      const dx=px-lastX,dz=pz-lastZ,d=Math.max(.001,Math.hypot(dx,dz));
      const width=beam*(side ? 1.01+1.24*t : 1.92+1.16*t)*(narrow?.62:1);
      const s=width*dz/d,c=-width*dx/d;
      ctx.save();
      ctx.globalAlpha=alpha*(side?.72:.69)*u;
      ctx.transform(s,c,dx,dz,lastX-.5*s,lastZ-.5*c);
      ctx.drawImage(foam,0,((i*28-143*now+side*111)%512+512)%512,128,29,0,-.014,1,1.034);
      ctx.restore();
      lastX=px; lastZ=pz;
    }
  }
  ctx.restore();
}

function crate(ctx:CanvasRenderingContext2D, x:number, z:number, w:number, d:number) {
  ctx.fillStyle='#241f1bb3';
  ctx.fillRect(x-w*.5+.09,z-d*.5+.08,w,d);
  ctx.fillStyle='#bea06a';
  ctx.fillRect(x-w*.5,z-d*.5,w,d);
  ctx.fillStyle='#372f25';
  for(const s of [-1,1]) ctx.fillRect(x+w*s*.3-w*.046,z-d*.5,w*.092,d);
  ctx.fillStyle='#f6e1ba';
  ctx.fillRect(x-w*.13,z-.13*d,w*.26,.27*d);
}

function trolley(ctx:CanvasRenderingContext2D, r:Float32Array, i:number, age:number) {
  const phase=(r[i+11]+Math.min(.46,age)*r[i+12])%1;
  const along=1.79+(r[i+3]-2.713)*ease((Math.min(phase,1-phase)-.062)/.378);
  const loaded=r[i+13]>.5 ? phase>.55 && phase<.96 : phase<.46 || phase>.96;
  ctx.translate(0,-along);
  ctx.fillStyle='#20242b';
  ctx.fillRect(-.63,-.72,1.26,1.52);
  ctx.fillStyle='#756354';
  ctx.fillRect(-.56,-.69,1.12,1.38);
  if(loaded)crate(ctx,0,0,1.1,1.14);
  ctx.fillStyle='#1b2b32';
  for(const s of [-1,1]) ctx.fillRect(s*.16-.086,1.025+s*.28*Math.sin(along*4.108),.18,.34);
  ctx.fillStyle='#c8732b';
  ctx.fillRect(-.255,.896,.51,.339);
  ctx.fillStyle='#223447';
  ctx.beginPath();
  ctx.arc(0,1.035,.162,0,2*Math.PI);
  ctx.fill();
}

function islandApron(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle='#18202aaf';
  ctx.fillRect(-9.5,0,19.5,16.5);
  for(let i=0;i<40;i++){
    ctx.fillStyle=i%3===0 ? '#826247' : '#9d7954';
    ctx.fillRect(-9.36,.4*i,18.72,.395);
  }
  for(const s of [-1,1]){
    for (let i=0;i<8;i++){
      ctx.fillStyle='#eddbba';
      ctx.fillRect(s*4.52-.061,2*i+.5,.122,1);
      ctx.fillStyle=i%2 ? '#373333' : '#ddb041';
      ctx.fillRect(s*9.39-.16,2*i+.29,.32,1.42);
    }
    for(const z of [.29,15.71]){
      ctx.fillStyle='#ffc157';
      ctx.fillRect(s*8.935-.23,z-.23,.46,.46);
    }
  }
}

function gangway(ctx: CanvasRenderingContext2D, ramp:number, open:number, beach:boolean) {
  const hinge=Math.max(0,ramp-Math.min(8.47,.69*ramp));
  const shortening=Math.cos(.94*(1-open));
  const width=beach ? 2.596 : 2.628;
  const edge=(z:number)=>z<=hinge ? z : hinge+(z-hinge)*shortening;
  const tip=edge(ramp);
  ctx.fillStyle='#101a26a8';
  ctx.fillRect(-width+.38,-tip+.48,2*width,tip);
  ctx.fillStyle=beach ? '#533827' : '#2b383f';
  ctx.fillRect(-width,-tip,2*width,tip);
  for(let n=0;n<36;n++) {
    const back=edge(n*ramp/36), front=edge((n+1)*ramp/36);
    ctx.fillStyle=['#856844','#957350','#a4835f','#8c7557','#8f7053'][n*3%5];
    ctx.fillRect(-width+.16,-front,width*2-.32,front-back-.037);
  }
  if(open<1) {
    ctx.fillStyle='rgba(20,25,30,'+(.44*(1-open))+')';
    ctx.fillRect(-width,-tip,2*width,tip-hinge);
  }
  for(const s of [-1,1]) {
    ctx.fillStyle='#422b1f55';
    ctx.fillRect(s*.936-.226,-tip,.452,tip);
    ctx.fillStyle='#e7d8b8';
    ctx.fillRect(s*1.874-.061,-tip,.122,tip);
    ctx.fillRect(s*(width-.066)-.047,-edge(ramp-2.84),.094,edge(ramp-2.84));
    for(let n=0;n<8;n++) {
      ctx.fillStyle=n%2 ? '#20272a' : '#eabc60';
      ctx.fillRect(s*2.097-.19,-tip+(.09+n*.36)*shortening,.38,.32*shortening);
    }
    ctx.fillStyle='#e4b450';
    ctx.fillRect(s*2.246-.196,-hinge-.13,.392,.26);
  }
}

function sandbags(ctx:CanvasRenderingContext2D, age:number) {
  for(let n=0;n<6;n++) {
    const t=ease((age-.14*n)/.43);
    if(!t)continue;
    ctx.save();
    ctx.globalAlpha*=Math.min(1,t*3.6);
    ctx.translate((n%3-1)*1.52+(n>=3?.42:0),Math.sin(n*2.71)*.14+(n>=3?-.12:0)+.9*(1-t));
    ctx.beginPath();
    ctx.roundRect(-.79,-.56,1.58,1.12,.33);
    ctx.fillStyle=n<3?'#765a42':'#a5895e';
    ctx.fill();
    ctx.lineWidth=.087;
    ctx.strokeStyle='#40331f';
    ctx.stroke();
    ctx.restore();
  }
}

export function paintWork(ctx:CanvasRenderingContext2D, view: MapView, x: number,
  r:Float32Array, i:number, now:number) {
  const kind=r[i+2];
  const age=Math.max(0,now-r[i+10]);
  const t=Math.min(1,age/.46);
  const parcel=kind===3;
  const z=r[i+1]+(parcel?r[i+9]*t:0);
  if(parcel)x+=r[i+8]*t;
  if(!view.visible(x,z,kind===0 || parcel ? 4 : r[i+3]+4))return;
  ctx.save();
  view.apply(ctx);
  ctx.translate(x,z);
  ctx.rotate(parcel ? displayedYaw(r[i+7],r[i+13],age) : r[i+7]);
  ctx.globalAlpha*=r[i+5];
  if (!kind) sandbags(ctx,now-r[i+4]);
  else if(parcel)crate(ctx,0,-.396,.546,.388);
  else if(kind===4)trolley(ctx,r,i,age);
  else if(kind===5)islandApron(ctx);
  else gangway(ctx,r[i+3],r[i+11]*(1-t)+r[i+12]*t,kind===2);
  ctx.restore();
}
