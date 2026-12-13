import { subdivisions, tileCode, TILE_MASK } from '../shaders/tile-grid';
import type { TerrainVisibility } from './chunk-visibility';
import { boxIntersectsFrustum } from './visibility';
import type { WorldManifest } from './types';

/** Conservative bounds, including the one texel fringe involved in
 * bilinear height interpolation. Built once from the immutable height map. */
export class TerrainTiles {
  readonly capacity: number;
  private readonly bounds = new Map<number, Float32Array>();

  constructor(private manifest: WorldManifest, heights: Float32Array) {
    const { chunksX, chunksY } = manifest.terrain;
    if (chunksX * chunksY * 3 > TILE_MASK + 1) throw Error('Terrain tile index exceeds the copy mask');
    this.capacity = chunksX * chunksY * 3 * 64;
    const { width, height } = manifest.fields.height;
    for (const n of [1,4,8]) {
      const nx = chunksX * n, ny = chunksY * n;
      const bounds = new Float32Array(nx * ny * 2);
      this.bounds.set(n, bounds);
      for (let row=0; row<ny; row++) {
        const first=Math.max(0,Math.floor(row*height/ny-.5));
        const last=Math.min(height-1,Math.ceil((row+1)*height/ny-.5));
        for (let col=0; col<nx; col++) {
          const west=Math.floor(col*width/nx-.5), east=Math.ceil((col+1)*width/nx-.5);
          let low=-1.85, high=1.75;
          for (let y=first; y<=last; y++) {
            for (let x=west; x<=east; x++) {
              const h=heights[y*width+((x+width)%width)];
              if (h>high) high=h;
              if (h<low) low=h;
            }
          }
          const i=2*(row*nx+col);
          bounds[i]=(high+low)*.5;
          bounds[i+1]=(high-low)*.5+.25;
        }
      }
    }
  }

  visible(coarse: TerrainVisibility, planes: Float32Array, base: number) {
    const { chunksX, chunksY, gridResolution }=this.manifest.terrain;
    const { width, height }=this.manifest.world;
    const count=chunksX*chunksY;
    const ids: number[]=[];
    const draws: TerrainVisibility['draws']=[];
    const chunks=[0,0,0,0,0];
    for(const draw of coarse.draws) {
      const n=subdivisions(draw.lod,gridResolution);
      const bounds=this.bounds.get(n)!;
      const w=width/(chunksX*n), d=height/(chunksY*n);
      const first=ids.length;
      for(let j=draw.firstInstance;j<draw.firstInstance+draw.instanceCount;j++){
        const id=coarse.instances[j];
        const copy=(Math.floor(id/count)-1)*width;
        const col=(id%chunksX)*n, row=Math.floor((id%count)/chunksX)*n;
        const before=ids.length;
        for(let v=0;v<n;v++) for(let u=0;u<n;u++){
          const i=2*((row+v)*chunksX*n+col+u);
          const x=(col+u+.5)*w+copy, z=(row+v+.5)*d;
          // Skirts only seal the original outer boundary. They cannot
          // occlude the surface above them from a terrain-relative camera.
          if(boxIntersectsFrustum(planes,x,bounds[i],z,w*.5+.02,bounds[i+1],d*.5+.02)) {
            ids.push(tileCode(id,n,v*n+u));
          }
        }
        if(ids.length!==before) chunks[draw.lod]++;
      }
      if(ids.length!==first)draws.push({firstInstance:base+first,instanceCount:ids.length-first,lod:draw.lod});
    }
    return { instances:Uint32Array.from(ids), draws, chunks };
  }
}
