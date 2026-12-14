import { type Design } from '../../../unit-art/collection/catalog';
import { overheadFrame, overheadLayout, overheadType } from '../../../unit-art/collection/overhead';
import sheets from '../../../unit-art/collection/overhead-spans.json';
import { carve } from '../../../unit-art/collection/workshop';
import { paintMiniature } from '../miniature';
import { createRaster } from './map-view';

const budget = 6 * 1024 * 1024; // RGBA pixels including silhouette masks

type Kind = ReturnType<typeof overheadType>;
interface Sheet {
  type: Kind;
  span: number;
  stride: number;
  tile: number;
  columns: number;
  pixels: number;
  source: HTMLImageElement | HTMLCanvasElement;
  shadow: HTMLCanvasElement;
  single: boolean;
  used: number;
}

function silhouette(source: HTMLCanvasElement | HTMLImageElement) {
  const ctx = createRaster(source.width/3,source.height/3);
  ctx.drawImage(source,0,0,ctx.canvas.width,ctx.canvas.height);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#0c1820';
  ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
  return ctx.canvas;
}

/** Nothing is requested for a masked army. A cold or offline client uses
 * the lowest-detail carving at its real scale while the sheet streams. */
export class OverheadLibrary {
  private cache = new Map<number, Sheet>();
  private pixels = 0;
  private generation = 0;

  begin() { this.generation++; }

  end() {
    if (this.pixels <= budget) return;
    for (const [index,sheet] of this.cache) {
      if (sheet.used === this.generation) break;
      this.pixels -= sheet.pixels;
      this.cache.delete(index);
      if (this.pixels <= budget) break;
    }
  }

  get(design: Design) {
    const cached = this.cache.get(design.index);
    if (cached) {
      if (cached.used!==this.generation) {
        this.cache.delete(design.index);
        this.cache.set(design.index,cached);
        cached.used = this.generation;
      }
      return cached;
    }
    const type = overheadType(design);
    const {tile,columns,frames,pitch} = overheadLayout(type);
    const [span,stride] = (sheets as Record<string,number[]>)[design.id];
    const proxySize = type==='foot' ? 45 : type==='hull' ? 150 : 90;
    const ctx = createRaster(proxySize,proxySize);
    const model = carve(design,2);
    const pixels = paintMiniature(model, {width:proxySize,height:proxySize,span,pitch,shadow:0});
    ctx.putImageData(new ImageData(pixels,proxySize),0,0);
    const height = tile * Math.ceil(frames.length/columns);
    const sheet:Sheet = {
      type,span,stride,source:ctx.canvas,shadow:silhouette(ctx.canvas),single:true,
      tile:proxySize,columns:1,pixels:tile*columns*height*10/9,used:this.generation,
    };
    this.cache.set(design.index,sheet);
    this.pixels += sheet.pixels;
    const image = new Image();
    image.onload = () => {
      if (this.cache.get(design.index)!==sheet || image.width!==tile*columns || image.height!==height) return;
      sheet.tile=tile;
      sheet.columns=columns;
      sheet.source=image;
      sheet.single=false;
      sheet.shadow=silhouette(image);
    };
    image.src='/models/overhead/'+design.id+'.webp';
    return sheet;
  }
}

export function paintModel(ctx: CanvasRenderingContext2D, sheet: Sheet, timing: {
  flags:number; elapsed:number; phase:number; travelled:number; age:number; attached:boolean; flight:number;
}, size: number, shadowX: number, shadowZ: number, drop: number, bank: number) {
  const { flags,elapsed,phase,travelled,age,attached,flight } = timing;
  const {type,source,shadow,tile,columns,stride} = sheet;
  const frame = sheet.single ? 0 : overheadFrame(type,flags,elapsed,phase,travelled/stride,age,attached,flight);
  const x = frame%columns*tile, y = Math.floor(frame/columns)*tile;
  ctx.save();
  // Clip under the closing deck hatch. The lead cargo stays at deck level.
  if (drop>0) {
    ctx.beginPath();
    ctx.rect(-size*.5,-size*.5,size,size*Math.max(0,1-drop));
    ctx.clip();
  }
  ctx.scale(type==='air' ? Math.cos(bank*.54) : 1,-1);
  const a=ctx.globalAlpha;
  ctx.globalAlpha*=type==='hull' ? .61 : attached ? .42 : .53-.26*flight;
  ctx.drawImage(shadow,x/3,y/3,tile/3,tile/3,
    shadowX-size*.5,-shadowZ-size*.5,size,size);
  ctx.globalAlpha=a;
  ctx.drawImage(source,x,y,tile,tile,-size*.5,-size*.5,size,size);
  ctx.restore();
}
