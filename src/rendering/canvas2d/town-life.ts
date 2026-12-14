import { LIFE_STRIDE, type TownLife } from '../scenery/town-life';
import { createRaster, type MapView } from './map-view';

let tuft: HTMLCanvasElement | undefined;
function softEdge() {
  const ctx = createRaster(48,48);
  const falloff = ctx.createRadialGradient(24,24,1,24,24,24);
  falloff.addColorStop(0, 'rgba(248,246,236,.93)');
  falloff.addColorStop(.47, 'rgba(223,223,221,.61)');
  falloff.addColorStop(1, 'rgba(201,211,216,0)');
  ctx.fillStyle = falloff;
  ctx.fillRect(0,0,48,48);
  return ctx.canvas;
}

export function paintTownLife(ctx: CanvasRenderingContext2D, view: MapView, life: TownLife, daylight: number) {
  const { records: a, birds, puffs } = life;
  if (!birds && !puffs) return;
  ctx.save();
  view.apply(ctx);
  for (let j = 0; j < puffs + birds; j++) {
    const i = j * LIFE_STRIDE;
    const x = a[i], z = a[i+2], r = a[i+3];
    if (j < puffs) {
      ctx.globalAlpha = a[i+5] * (.142 + .52 * daylight);
      ctx.drawImage(tuft ??= softEdge(), x-r, z-r, 2*r, 2*r);
    } else {
      ctx.save();
      ctx.translate(x,z);
      ctx.rotate(a[i+4]);
      ctx.scale(r,r*(1-a[i+6]**2*.46));
      ctx.globalAlpha = a[i+5];
      ctx.fillStyle = '#edece5';
      ctx.beginPath();
      ctx.moveTo(-.19,-.9);
      ctx.lineTo(.18,-.34);
      ctx.lineTo(.114,-.065);
      ctx.lineTo(.32,0);
      ctx.lineTo(.114,.065);
      ctx.lineTo(.18,.34);
      ctx.lineTo(-.19,.9);
      ctx.lineTo(-.043,.39);
      ctx.lineTo(-.22,0);
      ctx.lineTo(-.043,-.39);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();
}
