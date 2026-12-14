import type { MapView } from './map-view';

function scatter(x: number, z: number, cycle: number): number {
  const h = Math.imul(x, 73856093) ^ Math.imul(z, 19349663) ^ Math.imul(cycle, 83492791);
  const a = Math.imul(h ^ h >>> 16, 0x7feb352d);
  return ((a ^ a >>> 15) >>> 0) / 4294967296;
}

/** Batches of streaks, then tiny rings where the drops meet the map.
 * Anchor to cells so tracking the column doesn't drag the shower along. */
export function drawRain(
  ctx: CanvasRenderingContext2D, view: MapView, worldWidth: number,
  seconds: number, rain: number, quality: number,
): void {
  const { left, top, right, bottom } = view.bounds;
  const octave = Math.log2(Math.max(32, view.distance) / 32);
  const lower = Math.floor(octave);
  const fraction = octave - lower;
  const blend = fraction * fraction * (3 - 2 * fraction);
  const rings: number[] = [];
  const [ox, oy] = view.point(0, 0);
  const [wx, wy] = view.point(.94, .34);
  // A low camera sees the vertical fall as well as drift downwind.
  const dx = (wx - ox) / view.scale * (.53 + .34 * rain);
  const dy = (wy - oy) / view.scale * (.53 + .34 * rain) + 1.16;
  const cells = Math.min(20, Math.max(6, view.height * Math.sqrt(quality) / 40));

  ctx.lineWidth = .85;
  for (let level = lower; level <= lower + 1; level++) {
    const weight = level === lower ? 1 - blend : blend;
    if (weight < .02) continue;
    const columns = Math.max(3, Math.round(worldWidth * cells / (32 * 2 ** level)));
    const step = worldWidth / columns;
    const pad = 76 / view.scale;
    ctx.strokeStyle = `rgba(182,211,219,${rain * weight * .286})`;
    ctx.beginPath();
    rings.length = 0;
    for (let z = Math.floor((top - pad) / step); z * step <= bottom + pad; z++) {
      for (let x = Math.floor((left - pad) / step); x * step <= right + pad; x++) {
        const col = x - Math.floor(x / columns) * columns;
        const seed = scatter(col, z, level + 29);
        const t = seconds * (1.29 + seed * .87) + scatter(col, z, level + 59);
        const cycle = Math.floor(t);
        const age = t - cycle;
        const px = x + scatter(col, z + 113, cycle);
        const pz = z + scatter(col + 93, z, cycle);
        const [u, v] = view.point(px * step, pz * step);
        if (age >= .9) {
          if (seed < .25 && view.distance < 210) rings.push(u, v, .45 + (age - .9) * 24);
          continue;
        }
        const offset = (.9 - age) * 48;
        const end = offset + Math.min(4 + seed * 4.8, age * 110, offset * 3);
        ctx.moveTo(u - dx * offset, v - dy * offset);
        ctx.lineTo(u - dx * end, v - dy * end);
      }
    }
    ctx.stroke();
    if (!rings.length) continue;
    ctx.beginPath();
    for (let i = 0; i < rings.length; i += 3) {
      ctx.moveTo(rings[i] + rings[i+2], rings[i+1]);
      ctx.ellipse(rings[i], rings[i+1], rings[i+2], rings[i+2] * .64, 0, 0, Math.PI * 2);
    }
    ctx.stroke();
  }
}
