import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decodeCampaignModel } from '../../src/rendering/land-model.ts';
import { paintMiniature } from '../../src/rendering/miniature.ts';
import { collection } from './catalog.ts';
import { carve } from './workshop.ts';
import { overheadLayout, overheadType } from './overhead.ts';

const directory = fileURLToPath(new URL('../../public/models/', import.meta.url));
const out = directory + 'overhead/';
mkdirSync(out, { recursive:true });
const sheets = {};
const anchors = {};
const aa = 3;

function pose(model, palettes, clip, phase) {
  const { matrices, metadata } = palettes;
  const frame = metadata[clip*4] + Math.round((metadata[clip*4+1]-1)*phase);
  const v=model.vertices, copy=v.slice();
  for(let i=0;i<model.weights.length;i++){
    const m=(frame*metadata[32]+model.weights[i])*16;
    const o=i*7;
    for(let k=0;k<3;k++){
      copy[o+k]=v[o]*matrices[m+k]+v[o+1]*matrices[m+k+4]+v[o+2]*matrices[m+k+8]+matrices[m+k+12];
      copy[o+3+k]=v[o+3]*matrices[m+k]+v[o+4]*matrices[m+k+4]+v[o+5]*matrices[m+k+8];
    }
  }
  return copy;
}

// Resolve coverage separately from paint so the visible edge never inherits black from empty texels.
function resolve(image, pixels, width, n, columns, tile) {
  const x = n%columns*tile, y = Math.floor(n/columns)*tile;
  for(let j=0;j<tile;j++) for(let i=0;i<tile;i++) {
    let a=0, r=0, g=0, b=0;
    for(let v=0;v<aa;v++) for(let u=0;u<aa;u++) {
      const o=4*((j*aa+v)*tile*aa+i*aa+u);
      if(!pixels[o+3]) continue;
      r+=pixels[o]; g+=pixels[o+1]; b+=pixels[o+2]; a++;
    }
    if(!a)continue;
    if(!i || !j || i===tile-1 || j===tile-1) throw Error('Cropped filmstrip');
    const t=4*((y+j)*width+x+i);
    image[t]=Math.round(r/a); image[t+1]=Math.round(g/a); image[t+2]=Math.round(b/a);
    image[t+3]=Math.round(255*a/(aa*aa));
  }
}

for (const design of collection) {
  const { id }=design;
  const type=overheadType(design);
  const {tile,columns,pitch,frames}=overheadLayout(type);
  const width=columns*tile, height=Math.ceil(frames.length/columns)*tile;
  const image=Buffer.alloc(width*height*4);
  const bytes=readFileSync(directory+'campaign/'+id+'.glb.gz');
  const {palettes,lods,metadata}=await decodeCampaignModel(Uint8Array.from(bytes).buffer,id);
  const scaled=v=>v.map(n=>Number((n*metadata.scale).toFixed(4)));
  if(type==='air') anchors[id]={tip:scaled(metadata.sockets['Tip.R'])};
  else if(!design.packed && design.family!=='transport') {
    const {fireMuzzle,turretPivot,extraMounts}=palettes;
    const points=[{point:fireMuzzle,pivot:turretPivot,restYaw:0},...extraMounts];
    anchors[id]={effects:points.map(({point,pivot,restYaw})=>[...scaled(point),...scaled(pivot),Number(restYaw.toFixed(5))])};
  }
  const model=carve(design,0);
  if(model.weights.length!==lods[0].pos.length/3) throw Error('Rebuild collection first: '+id);
  const poses=frames.map(([clip,t])=>pose(model,palettes,clip,t));
  let radius=0, halfWidth=0, halfLength=0, top=0;
  for(const v of poses) for(let j=0;j<v.length;j+=7) {
    if(v[j+1]>=-.08) {
      halfWidth=Math.max(halfWidth,Math.abs(v[j]));
      halfLength=Math.max(halfLength,Math.abs(v[j+2]));
      top=Math.max(top,v[j+1]);
    }
    radius=Math.max(radius,Math.abs(v[j]),Math.abs(v[j+2]*Math.sin(pitch)-v[j+1]*Math.cos(pitch)));
  }
  const span=Math.ceil(radius*2.12*1000)/1000;
  for(const [i,vertices] of poses.entries()) {
    const pixels=paintMiniature({...model,vertices,skylight:lods[0].shade},
      {width:tile*aa,height:tile*aa,span,pitch,ground:type==='hull'?-.11:-.04,shadow:0,texture:.043});
    resolve(image,pixels,width,i,columns,tile);
  }
  const result=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgba',
    '-s',width+'x'+height,'-i','pipe:0','-frames:v','1','-c:v','libwebp','-quality','94',
    '-compression_level','5',out+id+'.webp'],{input:image});
  if(result.status!==0) throw result.error ?? Error(result.stderr.toString());
  sheets[id]=[span,Number(metadata.stride.toFixed(5)), ...[halfWidth,halfLength,top].map(v=>Math.ceil(v*100)/100)];
  console.log(id, width+'x'+height, frames.length+' frames');
}
for(const [file,data] of [['overhead-spans.json',sheets],['effect-anchors.json',anchors]]) {
  writeFileSync(new URL(file,import.meta.url),'{\n'+Object.entries(data).map(
  ([id,record])=>'  "'+id+'": '+JSON.stringify(record)).join(',\n')+'\n}\n');
}
