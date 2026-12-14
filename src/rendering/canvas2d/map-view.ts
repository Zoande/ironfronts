import type { StrategyCamera } from '../camera';
import type { WorldManifest } from '../types';

export interface MapBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export class MapView {
  readonly bounds: MapBounds;
  readonly copies: number[];
  readonly scale: number;
  readonly distance: number;
  private readonly a: number;
  private readonly b: number;
  private readonly c: number;
  private readonly d: number;
  private readonly e: number;
  private readonly f: number;

  constructor(
    camera: StrategyCamera,
    readonly width: number,
    readonly height: number,
    world: WorldManifest['world'],
  ) {
    const m = camera.viewProjection;
    const halfWidth = width / 2;
    const halfHeight = height / 2;
    this.a = m[0] * halfWidth;
    this.b = -m[1] * halfHeight;
    this.c = m[8] * halfWidth;
    this.d = -m[9] * halfHeight;
    this.e = (m[12] + 1) * halfWidth;
    this.f = (1 - m[13]) * halfHeight;
    this.distance = camera.distance;
    this.scale = Math.hypot(this.a, this.c);
    const determinant = this.a * this.d - this.b * this.c;
    const halfX = (Math.abs(this.d) * halfWidth + Math.abs(this.c) * halfHeight) / Math.abs(determinant);
    const halfZ = (Math.abs(this.b) * halfWidth + Math.abs(this.a) * halfHeight) / Math.abs(determinant);
    const [x, , z] = camera.target;
    this.bounds = { left: x - halfX, right: x + halfX, top: z - halfZ, bottom: z + halfZ };
    const first = world.wrapX ? Math.floor(this.bounds.left / world.width) : 0;
    const last = world.wrapX ? Math.floor(this.bounds.right / world.width) : 0;
    this.copies = Array.from({ length: last - first + 1 }, (_, index) => (first + index) * world.width);
  }

  /** A hull or its wake can be visible even when the map seam itself is offscreen. */
  extendedCopies(world:WorldManifest['world'], radius:number):number[] {
    if(!world.wrapX)return this.copies;
    const first=Math.floor((this.bounds.left-radius)/world.width);
    const last=Math.floor((this.bounds.right+radius)/world.width);
    return this.copies.length===last-first+1 ? this.copies :
      Array.from({length:last-first+1},(_,i)=>(first+i)*world.width);
  }

  apply(ctx: CanvasRenderingContext2D, offset = 0): void {
    ctx.transform(this.a, this.b, this.c, this.d, this.e + this.a * offset, this.f + this.b * offset);
  }

  ground(x:number,y:number):[number,number] {
    const det=this.a*this.d-this.b*this.c;
    const dx=x-this.e,dy=y-this.f;
    return [(dx*this.d-dy*this.c)/det,(dy*this.a-dx*this.b)/det];
  }

  point(x: number, z: number): [number, number] {
    return [this.a * x + this.c * z + this.e, this.b * x + this.d * z + this.f];
  }

  visible(x: number, z: number, radius = 0): boolean {
    const [px, py] = this.point(x, z);
    const padding = radius * this.scale;
    return px >= -padding && py >= -padding && px <= this.width + padding && py <= this.height + padding;
  }
}

export function unwrapMapX(x: number, near: number, width: number, wrap: boolean): number {
  return wrap ? x - Math.round((x - near) / width) * width : x;
}

export function createRaster(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable');
  return context;
}
