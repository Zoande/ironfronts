import type { Carving, V } from './sculpt';

export interface Surface {
  pos: Float32Array;
  norm: Float32Array;
  uv: Uint16Array;
  joints: Uint8Array;
  weights: Uint8Array;
  shade: Uint8Array;
  indices: Carving['indices'];
  min: V;
  max: V;
}

/** One UV address space for all campaigns and all LODs. A guard band
 * around each swatch prevents unrelated paint bleeding into a mip. */
export function surface(model: Carving, occlusion?: Uint8Array): Surface {
  const { vertices: data, weights, indices }=model;
  const n=weights.length;
  const min: V=[Infinity,Infinity,Infinity], max: V=[-Infinity,-Infinity,-Infinity];
  const out: Surface = {pos:new Float32Array(3*n),norm:new Float32Array(3*n),uv:new Uint16Array(2*n),
    joints:new Uint8Array(n*4),weights:new Uint8Array(n*4),shade:new Uint8Array(n*4),indices,min,max};
  for(let i=0;i<n;i++) {
    const k=i*7, p=i*3, texel=data[k+6];
    for(let d=0;d<3;d++) {
      const v=Math.round(data[k+d]*8192)/8192;
      out.pos[p+d]=v;
      out.norm[p+d]=Math.round(data[k+3+d]*16384)/16384;
      min[d]=Math.min(min[d],v);
      max[d]=Math.max(max[d],v);
    }
    const x=data[k],y=data[k+1],z=data[k+2];
    out.uv[i*2] = Math.round(65535*((texel%8)+.5+.396*Math.sin(x*1.617+z*.814+y*.287))/8);
    out.uv[i*2+1] = Math.round(65535*(Math.floor(texel/8)+.5+.396*Math.sin(z*1.17-x*.774+y*2.824))/8);
    out.joints[i*4]=weights[i];
    out.weights[i*4]=255;
    const value=occlusion?.[i] ?? 255;
    out.shade[i*4]=out.shade[i*4+1]=out.shade[i*4+2]=value;
    out.shade[i*4+3]=255;
  }
  return out;
}
