import type { CanonicalRoadNetworkMetadata, WorldManifest } from '../types';
import { type MapView, unwrapMapX, createRaster } from './map-view';

type Bridge = { x: number; z: number; radius: number; deck: Path2D; rails: Path2D; joints: Path2D; ends: Path2D };
type Sample = { x: number; z: number; d: number };
type Span = NonNullable<WorldManifest['terrain']['bridgeSpans']>[number];

/** Use the exact range of centreline samples covered by the mesh arches.
 * Navigation values alone also include the graded approach at either end. */
export function crossingPoints(
  span: Span, world: WorldManifest['world'], network: CanonicalRoadNetworkMetadata, data: Float32Array,
): Sample[] {
  const edge = network.edges[span.edge];
  const { from, to } = span;
  if (!edge || edge.id !== span.edge || edge.dotted || from < 0 || from >= to || to >= edge.pointCount) return [];
  const path: Sample[] = [];
  for (let i = from; i <= to; i++) {
    const k = (edge.pointOffset + i) * 2;
    const prev = path.at(-1);
    const x = prev ? unwrapMapX(data[k], prev.x, world.width, world.wrapX) : data[k];
    const z = data[k+1];
    if (!Number.isFinite(x + z)) return [];
    const step = prev ? Math.hypot(x - prev.x, z - prev.z) : 0;
    if (!prev || step > .001) path.push({x, z, d: (prev?.d ?? 0) + step});
  }
  return path.length < 2 ? [] : path;
}

export function crossingPaths(manifest: WorldManifest, network: CanonicalRoadNetworkMetadata, data: Float32Array): Bridge[] {
  const out: Bridge[] = [];
  for (const span of manifest.terrain.bridgeSpans ?? []) {
    const path = crossingPoints(span, manifest.world, network, data);
    if (!path.length) continue;
    const end = path.length - 1;
    const deck = new Path2D(), rails = new Path2D(), joints = new Path2D(), ends = new Path2D();
    for (const sign of [-1, 1]) {
      let next = 0, row = 0;
      for (let i = 0; i <= end; i++) {
        const {x, z, d} = path[i];
        let a = i, b = i;
        while (a > 0 && d - path[a].d < 4.1) a--;
        while (b < end && path[b].d - d < 4.1) b++;
        const dx = path[b].x - path[a].x, dz = path[b].z - path[a].z;
        const inv = sign / Math.max(.001, Math.hypot(dx,dz));
        const nx = -dz * inv, nz = dx * inv;
        if (sign < 0) {
          if (i) deck.lineTo(x,z);
          else deck.moveTo(x,z);
          while (d >= next) {
            const delta = next - d;
            const tx = x + delta * dx * -inv, tz = z + delta * dz * -inv;
            // Stagger the short joints so the deck reads as masonry.
            joints.moveTo(tx-2.33*nx, tz-2.33*nz);
            joints.lineTo(tx+2.33*nx, tz+2.33*nz);
            for (let gap = -2.04 + (row % 2)*.35; gap < 2.18; gap += .70) {
              joints.moveTo(tx+gap*nx, tz+gap*nz);
              const length = Math.min(.38, path[end].d - next);
              joints.lineTo(tx+gap*nx - dx*inv*length, tz+gap*nz - dz*inv*length);
            }
            row++;
            next += .38;
          }
        }
        const u = x + nx * 2.45, v = z + nz * 2.45;
        const isOpen = ((span.gaps?.[i-1] ?? 0) & (sign < 0 ? 1 : 2)) !== 0;
        if (i && !isOpen) rails.lineTo(u,v);
        else rails.moveTo(u,v);
        if ((!i && !((span.gaps?.[0] ?? 0) & (sign < 0 ? 1 : 2))) || (i === end && !isOpen)) {
          ends.moveTo(u-.44*nx, v-.44*nz);
          ends.lineTo(u+.44*nx, v+.44*nz);
        }
      }
    }
    out.push({x: path[0].x, z: path[0].z, radius: path[end].d + 4, deck, rails, ends, joints});
  }
  return out;
}

export function drawCrossings(ctx: CanvasRenderingContext2D, view: MapView, world: WorldManifest['world'], spans: Bridge[]) {
  if (!spans.length || view.scale < .18) return;
  const stroke = (path: Path2D, width: number, colour: string) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.stroke(path);
  };
  for (const offset of view.extendedCopies(world, 58)) {
    ctx.save();
    view.apply(ctx, offset);
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = Math.min(1, view.scale * 2.27);
    const visible = spans.filter(s => view.visible(s.x + offset, s.z, s.radius));
    // Paint each layer across the whole junction. The second branch
    // must not cast a shadow or draw a retaining wall on the first.
    for (const s of visible) {
      ctx.save();
      ctx.translate(.76, 1.21);
      stroke(s.deck, 6.24, 'rgba(23,21,19,.46)');
      ctx.restore();
    }
    for (const s of visible) stroke(s.deck, Math.max(5.62, 2.35 / view.scale), '#403529');
    for (const s of visible) {
      stroke(s.deck, Math.max(4.87, 1.18 / view.scale), '#95816a');
      if (view.scale < .72) continue;
      stroke(s.deck, 3.92, '#ac987e');
      stroke(s.deck, 1.36, '#b7a084');
      if (view.scale > 2.13) stroke(s.joints, .042, '#726451');
    }
    if (view.scale >= .72) for (const s of visible) {
      stroke(s.rails, .79, '#54493c');
      stroke(s.rails, .45, '#ecdbbb');
      ctx.setLineDash([.92,.17]);
      stroke(s.rails, .36, '#cfb99a');
      ctx.setLineDash([]);
      stroke(s.ends, 1.04, '#504231');
      stroke(s.ends, .8, '#d6c199');
    }
    ctx.restore();
  }
}

/** World-locked grit, generated once and shared by every road stroke. */
export function roadSurface(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const size = 128;
  const tile = createRaster(size, size);
  const image = tile.createImageData(size, size);
  let seed = 0x81717bb7;
  for (let i = 0; i < image.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const dust = (seed / 4294967296 - .5) * 54;
    const x = (i >> 2) % size, z = (i >> 2) / size | 0;
    const patina = 8 * Math.cos((x + 2*z) * Math.PI / 64) + 11 * Math.sin((x*3-z*5) * Math.PI / 64);
    image.data[i] = 170 + dust + patina;
    image.data[i+1] = 144 + dust + patina;
    image.data[i+2] = 106 + dust * .88 + patina;
    image.data[i+3] = 244;
  }
  tile.putImageData(image, 0, 0);
  const pattern = ctx.createPattern(tile.canvas, 'repeat');
  pattern?.setTransform(new DOMMatrix().scale(.133));
  return pattern;
}
