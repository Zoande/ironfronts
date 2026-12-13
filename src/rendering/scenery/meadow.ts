import { MEADOW_RADIUS, MEADOW_RANGE } from '../../shaders/foliage';
import { boxIntersectsFrustum, sphereIntersectsFrustum } from '../visibility';
import type { QualityLevel } from '../../graphics/quality';

const PAGE = 12;
const SIDE = 13;
const PAGES = Math.ceil(MEADOW_RADIUS/PAGE);
const CACHE_LIMIT = 256;
export const MEADOW_LIMIT = SIDE * SIDE * (PAGES*2+1)**2;

interface Bounds { width: number; height: number; wrapX: boolean }
type Sample = (x:number,z:number) => number;
type Clear = (x:number,z:number) => boolean;

/** Only the ground near the camera has individual stems. Generate a page
 * once on entry, keep a second view's worth to retrace a pan, and upload
 * one buffer of visible stems when the camera moves. Seeds repeat on the seam.
 * No global vegetation list or extra campaign data needed. */
export class Meadow {
  private pages = new Map<number, Float32Array>();
  private previous = '';
  private count = 0;
  private readonly columns: number;
  private readonly size: number;
  private readonly batch = new Float32Array(MEADOW_LIMIT*4);
  private buffer?: GPUBuffer;

  constructor(private world: Bounds, private clear: Clear, private heightAt: Sample) {
    this.columns = Math.max(1,Math.floor(world.width/PAGE));
    this.size = world.width/this.columns;
  }

  invalidate() {
    this.pages.clear();
    this.previous = '';
  }

  private page(px: number, pz: number) {
    const key=pz*this.columns+px;
    const known=this.pages.get(key);
    if(known) return known;
    const roots=new Float32Array(SIDE*SIDE*4);
    let at=0, random=Math.imul(key+31,0x6da43ffb);
    const next=()=>{
      random=(Math.imul(random,1664525)+1013904223)>>>0;
      return random/4294967296;
    };
    for(let i=0;i<SIDE*SIDE;i++){
      const x=(px+(i%SIDE+next())/SIDE)*this.size;
      const z=(pz+(Math.floor(i/SIDE)+next())/SIDE)*PAGE;
      const seed=next();
      if(z>=this.world.height || !this.clear(x,z)) continue;
      roots[at++]=x;
      roots[at++]=this.heightAt(x,z);
      roots[at++]=z;
      roots[at++]=seed;
    }
    const result=roots.slice(0,at);
    if(this.pages.size>=CACHE_LIMIT) this.pages.delete(this.pages.keys().next().value!);
    this.pages.set(key,result);
    return result;
  }

  gather(x:number,z:number,quality:QualityLevel,planes?:Float32Array,revision=0): Float32Array<ArrayBuffer> | undefined {
    const cx=Math.floor(x/this.size), cz=Math.floor(z/PAGE);
    const id=cx+'/'+cz+'/'+quality+'/'+revision;
    if(id===this.previous) return;
    this.previous=id;
    let used=0;
    for(let j=cz-PAGES;j<=cz+PAGES;j++){
      if(j<0 || j*PAGE>=this.world.height) continue;
      for(let i=cx-PAGES;i<=cx+PAGES;i++){
        if((cx-i)**2+(cz-j)**2>(PAGES+1.33)**2) continue;
        const copy=Math.floor(i/this.columns);
        if(!this.world.wrapX && copy!==0) continue;
        // Conservative bound covers the full campaign relief, including caps.
        if(planes && !boxIntersectsFrustum(planes,(i+.5)*this.size,31,(j+.5)*PAGE,
          this.size*.5+2,37,PAGE*.5+2)) continue;
        const roots=this.page(i-copy*this.columns,j);
        const offset=copy*this.world.width;
        for(let r=0;r<roots.length;r+=4) {
          if(quality==='medium' && roots[r+3]>.48) continue;
          if(planes && !sphereIntersectsFrustum(planes,roots[r]+offset,roots[r+1],roots[r+2],2.1))continue;
          this.batch[used++]=roots[r]+offset;
          this.batch[used++]=roots[r+1];
          this.batch[used++]=roots[r+2];
          this.batch[used++]=roots[r+3];
        }
      }
    }
    this.count=used/4;
    return this.batch.subarray(0,used);
  }

  draw(device:GPUDevice, pass:GPURenderPassEncoder, pipeline:GPURenderPipeline,
    x:number,z:number,distance:number,quality:QualityLevel,planes:Float32Array,revision:number) {
    if(distance>=MEADOW_RANGE || quality==='low')return 0;
    const next=this.gather(x,z,quality,planes,revision);
    if(!this.count) return 0;
    this.buffer ??= device.createBuffer({label:'near grass and crops',size:this.batch.byteLength,
      usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
    if(next) device.queue.writeBuffer(this.buffer,0,next);
    pass.setPipeline(pipeline);
    pass.setVertexBuffer(0,this.buffer);
    pass.draw(12,this.count);
    return this.count;
  }
}
