import type { Carving } from './sculpt';

/** Offline cosine-weighted visibility. Rasterize the actual triangles
 * from distributed directions and accumulate a short-range skylight
 * term at every vertex, including the inside of wheels and deck houses.
 * No baked sun direction. The real campaign sun moves independently. */
export function ambient(model: Pick<Carving, 'vertices' | 'indices'>, views = 24, resolution = 412): Uint8Array {
  const { vertices: v, indices: f } = model;
  const count = v.length/7;
  const local = new Float32Array(count*4);
  const occ = new Float32Array(count);
  const total = new Float32Array(count);
  const depth = new Float32Array(resolution*resolution);
  const out = new Uint8Array(count);
  let radius = 0;
  for(let i=0;i<v.length;i+=7) radius=Math.max(radius,Math.hypot(v[i],v[i+1],v[i+2]));
  const scale = (resolution-8) / (radius*2);
  const limit = Math.max(12, Math.min(87, scale*1.1));
  for(let step=0;step<views;step++) {
    const yaw=step*2.39996323;
    const c=Math.cos(yaw), s=Math.sin(yaw);
    const y=(step+.5)*1.88/views-.88, h=Math.sqrt(1-y*y);
    for(let i=0;i<count;i++) {
      const o=i*7, a=v[o]*c-v[o+2]*s, b=v[o]*s+v[o+2]*c;
      local[i*4]=(resolution/2)+a*scale;
      local[i*4+1]=(resolution/2)+(b*y-v[o+1]*h)*scale;
      local[i*4+2]=(b*h+v[o+1]*y)*scale;
      local[i*4+3]=((v[o+3]*s+v[o+5]*c)*h+v[o+4]*y);
    }
    depth.fill(-Infinity);
    for(let j=0;j<f.length;j+=3) {
      const a=f[j]*4,b=f[j+1]*4,d=f[j+2]*4;
      const x=local[a],y0=local[a+1],z=local[a+2];
      const px=local[b]-x,py=local[b+1]-y0,pz=local[b+2]-z;
      const qx=local[d]-x,qy=local[d+1]-y0,qz=local[d+2]-z;
      const det=px*qy-qx*py;
      if(det>=-.026) continue;
      const x0=Math.ceil(x+Math.min(0,px,qx)), x1=Math.floor(x+Math.max(0,px,qx));
      const y1=Math.floor(y0+Math.max(0,py,qy));
      const du=qy/det,dv=-py/det;
      for(let r=Math.ceil(y0+Math.min(0,py,qy));r<=y1;r++) {
        let u=(x0-x)*du-(r-y0)*qx/det, v0=(x0-x)*dv+(r-y0)*px/det;
        for(let l=x0;l<=x1;l++,u+=du,v0+=dv) {
          if(u<0 || v0<0 || u+v0>1) continue;
          const index=r*resolution+l;
          depth[index]=Math.max(depth[index],z+u*pz+v0*qz);
        }
      }
    }
    for(let i=0;i<count;i++) {
      const o=i*4, dot=local[o+3];
      if(dot<.042) continue;
      const x=local[o], v0=local[o+1], z=local[o+2];
      const j=Math.floor(v0)*resolution+Math.floor(x);
      const bias=Math.min(4.5,.51/dot)+.28;
      const weight=dot*(1.15+.46*y);
      let value=0;
      for(const row of [j,j+resolution]) for(let u=row;u<=row+1;u++) {
        const d=depth[u]-z-bias;
        if(d>0) value+=.32+.68*limit/(limit+d);
      }
      occ[i]+=weight*value*.25;
      total[i]+=weight;
    }
  }
  for(let i=0;i<count;i++) {
    const amount=occ[i]/Math.max(.001,total[i]);
    out[i]=Math.round(255*Math.max(.195,(1-amount*.635)**1.72));
  }
  return out;
}
