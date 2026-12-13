import { INK_RADIUS } from '../shaders/country-labels';

/** Signed distance in atlas pixels, encoded around 128. A chamfer sweep
 * preserves fractional coverage of the original serif edges. The outer
 * padding of every cell exceeds this radius, including diagonal strokes. */
export function inkField(rgba:Uint8ClampedArray, width:number,height:number) {
  const count=width*height;
  const field=new Float32Array(count);
  const bytes=new Uint8Array(count);
  for(let i=0;i<count;i++){
    const a=rgba[i*4+3];
    field[i]=a===0 ? -INK_RADIUS : a===255 ? INK_RADIUS : a/255-.5;
  }
  function probe(q:number,sign:number,d:number) {
    const neighbor=field[q]*sign;
    return neighbor<0 ? Math.max(0,d*.5) : neighbor+d;
  }
  for(const step of [1,-1]){
    for(let n=0;n<count;n++){
      const i=step>0?n:count-1-n;
      const left=n%width>0;
      const sign=field[i]<0 ? -1:1;
      let v=field[i]*sign;
      if(v<.5)continue;
      if(left)v=Math.min(v,probe(i-step,sign,1));
      if(n>=width) {
        const a=i-step*width;
        v=Math.min(v,probe(a,sign,1));
        if(left)v=Math.min(v,probe(a-step,sign,Math.SQRT2));
        if(n%width<width-1)v=Math.min(v,probe(a+step,sign,Math.SQRT2));
      }
      field[i]=v*sign;
    }
  }
  for(let i=0;i<count;i++)bytes[i]=Math.round(127.5+field[i]*127.5/INK_RADIUS);
  return bytes;
}
