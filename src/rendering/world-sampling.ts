import type { BinaryField } from './types';

export function sampleWrappedField(
  data: Float32Array | Uint16Array,
  field: BinaryField,
  worldWidth: number,
  worldHeight: number,
  worldX: number,
  worldZ: number,
): number {
  const x = wrap(Math.floor(worldX / worldWidth * field.width), field.width);
  const y = clamp(Math.floor(worldZ / worldHeight * field.height), 0, field.height - 1);
  return data[y * field.width + x] ?? 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

/** Same half-texel convention and linear filtering as heightAt in common.ts. */
export function sampleElevation(
  data: Float32Array, field: BinaryField, worldWidth: number, worldHeight: number,
  worldX: number, worldZ: number,
): number {
  const x = worldX / worldWidth * field.width - 0.5;
  const z = clamp(worldZ / worldHeight * field.height - 0.5, 0, field.height - 1);
  const x0 = wrap(Math.floor(x), field.width);
  const x1 = (x0 + 1) % field.width;
  const row = Math.floor(z) * field.width;
  const next = Math.min(row + field.width, (field.height - 1) * field.width);
  const u = x - Math.floor(x), v = z - Math.floor(z);
  const a = data[row + x0] * (1 - u) + data[row + x1] * u;
  const b = data[next + x0] * (1 - u) + data[next + x1] * u;
  return a * (1 - v) + b * v;
}

/** Mirror roadSurfaceAt in common.ts. Fewer than one pixel in a thousand
 * has any deck lift. Keep just those cells, including their neighbours
 * for the bilinear interpolation that happens before the 128 threshold. */
export class BridgeDecks {
  private pixels = new Map<number, number>();
  constructor(private width: number, private height: number) {}
  include(data: Uint8Array, i: number) {
    const x=i%this.width, row=i-x;
    for(let dz=-1;dz<=1;dz++) {
      const z=clamp(row+dz*this.width,0,(this.height-1)*this.width);
      for(let dx=-1;dx<=1;dx++){
        const key=z+wrap(x+dx,this.width);
        this.pixels.set(key,data[key*4]);
      }
    }
  }
  lift(u: number, v: number) {
    const x=u*this.width-.5, z=clamp(v*this.height-.5,0,this.height-1);
    const x0=wrap(Math.floor(x),this.width), x1=(x0+1)%this.width;
    const r0=Math.floor(z)*this.width,r1=Math.min(r0+this.width,(this.height-1)*this.width);
    const p=this.pixels.get(r0+x0);
    if(p===undefined) return 0;
    const a=x-Math.floor(x), b=z-Math.floor(z);
    const lo=p*(1-a)+(this.pixels.get(r0+x1)??0)*a;
    const hi=(this.pixels.get(r1+x0)??0)*(1-a)+(this.pixels.get(r1+x1)??0)*a;
    return Math.max(0,lo*(1-b)+hi*b-128)/12.7;
  }
}
