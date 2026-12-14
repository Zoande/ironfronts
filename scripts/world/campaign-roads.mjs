/**
 * Compile lit lanes and bridges directly from the *published* campaign routes.
 * The two water simulations can otherwise disagree on which edges are abstract.
 * Work exclusively on a render copy. Never replace a centreline or its cost.
 */
import { clamp, smoothstep, wrap } from './raster.mjs';
import { deckContact } from './deck-contact.mjs';
import { HALF_LANE, BRIDGE_WIDTH, tangent, landings, landingMesh } from './crossroads.mjs';
import { sampleHeight, unwrapNear } from '../infrastructure/common.mjs';

const STRIDE = 9;
const CHUNKS_X = 32, CHUNKS_Z = 16;
const LANE = 0, ABSTRACT = 1, DECK = 2, STONE = 3, COPING = 4, VIADUCT = 5;
const PLAZA = 6;

class Ribbon {
  constructor(count, width, height) {
    this.width = width;
    this.height = height;
    this.data = new Float32Array(count * STRIDE);
    this.buckets = Array.from({ length: CHUNKS_X * CHUNKS_Z }, () => []);
    this.count = 0;
    this.triangles = 0;
  }
  vertex(x, y, z, nx, ny, nz, u, v, material) {
    const index = this.count++;
    const o = index * STRIDE;
    if (o >= this.data.length) {
      const next = new Float32Array(Math.max(STRIDE * 32, this.data.length * 2));
      next.set(this.data);
      this.data = next;
    }
    const a = this.data;
    a[o] = x; a[o + 1] = y; a[o + 2] = z;
    a[o + 3] = nx; a[o + 4] = ny; a[o + 5] = nz;
    a[o + 6] = u; a[o + 7] = v; a[o + 8] = material;
    return index;
  }
  quad(a, b, c, d) {
    const x = wrap(this.data[STRIDE * a], this.width);
    const z = clamp(this.data[STRIDE * a + 2], 0, this.height - 0.001);
    const chunk = Math.floor(z / this.height * CHUNKS_Z) * CHUNKS_X + Math.floor(x / this.width * CHUNKS_X);
    this.buckets[chunk].push(a, b, c);
    this.triangles++;
    if (a !== d) {
      this.buckets[chunk].push(a, c, d);
      this.triangles++;
    }
  }
  finish() {
    const indices = new Uint32Array(this.triangles * 3);
    let cursor = 0;
    const ranges = this.buckets.map(bucket => {
      const firstIndex = cursor;
      indices.set(bucket, cursor);
      cursor += bucket.length;
      return { firstIndex, indexCount: bucket.length };
    });
    return { vertices: this.data.slice(0, this.count * STRIDE), indices, ranges };
  }
}

function decorateBridge(mesh, a, b, start, end) {
  // Retaining arches below the deck, gauged masonry, stone parapet and cap.
  // Reference heights follow the same graded deck as the road surface.
  const length = Math.max(0.1, end - start);
  const bays = Math.max(1, Math.round(length / 9));
  const bay = length / bays;
  for (const sign of [-1, 1]) {
    if ((a.gaps ?? 0) & (sign < 0 ? 1 : 2)) continue;
    const point = (p, width, dy) => [
      p.x + p.nx * width * sign, p.deck + dy, p.z + p.nz * width * sign,
    ];
    const strip = (w1, w2, y1, y2, y3, y4, facing, material) => {
      const normal = [a.nx * facing * sign, 1 - Math.abs(facing), a.nz * facing * sign];
      const vertex = (p, w, h, v) => mesh.vertex(...point(p, w, h), ...normal, p.d - start, v, material);
      mesh.quad(vertex(a, w1, y1, 0), vertex(b, w1, y2, 0),
        vertex(b, w2, y3, 1), vertex(a, w2, y4, 1));
    };
    const h = BRIDGE_WIDTH * 0.5;
    const base = p => {
      const along = (p.d - start) / bay;
      const t = (along - Math.floor(along) - 0.5) * 2.22;
      return Math.abs(t) < 1 ? -0.75 - (1 - Math.sqrt(1 - t * t)) * 2.35 : -6.8;
    };
    const ha = base(a), hb = base(b);
    strip(h - 0.11, h - 0.11, ha, hb, 0.08, 0.08, 1, STONE);
    strip(0, h - 0.11, ha, hb, hb, ha, 0, VIADUCT);
    strip(h - 0.055, h - 0.055, ha, hb, hb + 0.31, ha + 0.31, 1, COPING);
    strip(h + 0.08, h + 0.08, -0.15, -0.15, 0.51, 0.51, 1, STONE);
    strip(h - 0.39, h - 0.39, 0.51, 0.51, 0.0, 0.0, -1, STONE);
    strip(h + 0.11, h - 0.42, 0.54, 0.54, 0.54, 0.54, 0, COPING);
    strip(h + 0.11, h + 0.11, 0.41, 0.41, 0.54, 0.54, 1, COPING);
  }
}

function retainApproach(mesh, a, b) {
  for (const sign of [-1, 1]) {
    const corner = (p, lower) => {
      const w = sign * (p.span ? BRIDGE_WIDTH * 0.5 : HALF_LANE) * (lower ? 1.08 : 0.89);
      return mesh.vertex(p.x + p.nx * w, lower ? p.y - 1.45 : p.deck + 0.10, p.z + p.nz * w,
        sign * p.nx, 0.125, sign * p.nz, p.d, Number(lower), STONE);
    };
    mesh.quad(corner(a, false), corner(b, false), corner(b, true), corner(a, true));
  }
}

function gradeBridges(points, edge, bridges) {
  // Only short contiguous crossings along an actual, visible road. Never
  // connect an island, a pair of neighbouring towns or a dotted order link.
  for (let i = 1; i < points.length - 1; i++) {
    if (!points[i].water) continue;
    const start = i;
    while (i < points.length - 1 && points[i].water) i++;
    if (i - start < 2 || points[i].d - points[start].d > 44) continue;
    let a = start - 1, b = i;
    while (a > 0 && points[start].d - points[a].d < 3.2) a--;
    while (b < points.length - 1 && points[b].d - points[i].d < 3.2) b++;
    const first = points[a], last = points[b];
    const length = last.d - first.d;
    if (first.water || last.water || length < 5 || Math.abs(last.y - first.y) > 0.26 * length) continue;
    let crest = Math.max(first.y, last.y) + 1.28;
    for (let j = a; j <= b; j++) crest = Math.max(crest, points[j].water + 2.05, points[j].y + 0.57);
    const span = { start: first.d, end: last.d };
    for (let j = a; j <= b; j++) {
      const p = points[j];
      const f = (p.d - first.d) / length;
      p.deck = crest + 0.31 * Math.sin(Math.PI * f);
      p.span = span;
    }
    for (const direction of [-1, 1]) {
      const end = direction < 0 ? a : b;
      for (let j = end + direction; j >= 0 && j < points.length; j += direction) {
        const p = points[j];
        const rise = crest - Math.abs(p.d - points[end].d) * 0.19;
        if (rise < p.y || p.span || Math.abs(p.d - points[end].d) > 24) break;
        p.deck = Math.max(p.deck, rise);
      }
    }
    const middle = points[(a + b) >> 1];
    const straightness = Math.hypot(last.x - first.x, last.z - first.z) / length;
    bridges.push({ edge: edge.id, from: a, to: b, x: middle.x, z: middle.z, length, crest, straightness });
    i = b;
  }
}

// Keep bends, changes of grade and bridge sections. Drop redundant samples
// only when the error in the original polyline and elevation is subpixel.
function simplify(points) {
  const result = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = result[result.length - 1], b = points[i], c = points[i + 1];
    const t = (b.d - a.d) / Math.max(0.001, c.d - a.d);
    if (b.span || c.span || a.span || c.d - a.d > 5.3
      || Math.abs(a.x + t * (c.x - a.x) - b.x) > 0.032
      || Math.abs(a.z + t * (c.z - a.z) - b.z) > 0.032
      || Math.abs(a.deck + t * (c.deck - a.deck) - b.deck) > 0.033) result.push(b);
  }
  result.push(points[points.length - 1]);
  return result;
}

export function buildCampaignRoads({
  heights, width, height, worldWidth, worldHeight, network, centers,
  waterwayField, coastField, coastWidth, coastHeight, waterways,
}) {
  const ground = (x, z) => sampleHeight(heights, width, height, worldWidth, worldHeight, x, z);
  const cell = (x, z) => clamp(Math.floor(z / worldHeight * coastHeight), 0, coastHeight - 1) * coastWidth
    + wrap(Math.floor(x / worldWidth * coastWidth), coastWidth);
  const slabs = new Ribbon(Math.ceil(centers.length * 0.41), worldWidth, worldHeight);
  const links = new Ribbon(Math.ceil(centers.length * 0.024), worldWidth, worldHeight);
  const water = new Float32Array(coastWidth * coastHeight);
  for (let j = 0; j < waterways.length; j += 10) {
    const index = cell(waterways[j], waterways[j + 2]);
    water[index] = Math.max(water[index], waterways[j + 1]);
  }
  const roadField = new Uint8Array(coastWidth * coastHeight * 2);
  const roadClearance = new Uint8Array(coastWidth * coastHeight);
  const m = worldWidth / coastWidth, n = worldHeight / coastHeight;
  const reach = Math.ceil(6 / Math.min(m, n));
  const stamp = p => {
    const px = wrap(p.x, worldWidth) / m - 0.5, py = p.z / n - 0.5;
    for (let z = Math.max(0, Math.ceil(py - reach)); z <= Math.min(coastHeight - 1, Math.floor(py + reach)); z++) {
      for (let x = Math.ceil(px - reach); x <= Math.floor(px + reach); x++) {
        const dist = Math.sqrt((x - px) ** 2 * m ** 2 + (z - py) ** 2 * n ** 2);
        if (dist > 6) continue;
        const i = z * coastWidth + wrap(x, coastWidth);
        const j = i * 2;
        // The red channel is always below 0.5 for ordinary roads. The upper
        // half stores deck clearance for the CPU and GPU contact samplers.
        const value = Math.round((1 - smoothstep(0.82, 2.63, dist)) * 122);
        roadField[j] = Math.max(roadField[j], value);
        roadField[j + 1] = Math.max(roadField[j + 1], Math.round((1 - smoothstep(1.7, 4.65, dist)) * 255));
        roadClearance[i] = Math.max(roadClearance[i], Math.round((1 - smoothstep(3.2, 6, dist)) * 255));
      }
    }
  };
  const sample = edge => {
    const points = [];
    let d = 0;
    for (let k = edge.pointOffset; k < edge.pointOffset + edge.pointCount; k++) {
      const a = points.at(-1);
      const x = a ? unwrapNear(centers[k * 2], a.x, worldWidth) : centers[k * 2];
      const z = centers[k * 2 + 1];
      if (a) d += Math.hypot(x - a.x, z - a.z);
      const i = cell(x, z);
      const channel = Math.max(waterwayField[2 * i], waterwayField[2 * i + 1]) >= 128;
      const level = channel ? Math.max(0.35, water[i], ground(x, z) + 0.73)
        : coastField[i * 2] < 128 ? 0.35 : 0;
      const y = ground(x, z);
      points.push({ x, z, d, y, deck: y, water: level, nx: 0, nz: 0, span: null });
    }
    return points;
  };

  // Only keep the profiles of actual crossings until the approaches can
  // be solved together. Dry edges stay streaming even on the large map.
  const bridges = [], plans = new Map();
  for (const edge of network.edges) {
    if (edge.dotted || edge.pointCount < 2) continue;
    for (let j = edge.pointOffset; j < edge.pointOffset + edge.pointCount; j++) {
      const k = cell(centers[j * 2], centers[j * 2 + 1]) * 2;
      if (coastField[k] >= 128 && waterwayField[k] < 128 && waterwayField[k + 1] < 128) continue;
      const before = bridges.length;
      const path = sample(edge);
      gradeBridges(path, edge, bridges);
      if (bridges.length > before) plans.set(edge.id, path);
      break;
    }
  }
  const raisedNodes = landings(network.edges, bridges, plans, sample, worldWidth);
  for (const [id, level] of raisedNodes) {
    landingMesh(slabs, network.nodes[id], ground, level, PLAZA, STONE);
  }
  for (const edge of network.edges) {
    if (edge.pointCount < 2) continue;
    const mesh = edge.dotted ? links : slabs;
    const points = plans.get(edge.id) ?? sample(edge);
    if (!edge.dotted) for (const p of points) stamp(p);
    const nodes = simplify(points);
    let previous;
    for (let j = 0; j < nodes.length; j++) {
      const p = nodes[j];
      const a = nodes[Math.max(0, j - 1)], b = nodes[Math.min(nodes.length - 1, j + 1)];
      const length = Math.max(0.001, Math.hypot(b.x - a.x, b.z - a.z));
      // Average tangents over a vehicle wheelbase. A sharp turn at a
      // densely sampled corner must not fold the widened ribbon inside out.
      tangent(nodes, j);
      const {nx, nz} = p;
      const half = edge.dotted ? 0.64 : p.span ? BRIDGE_WIDTH * 0.5 : HALF_LANE;
      const h1 = ground(p.x - nx * half, p.z - nz * half), h2 = ground(p.x + nx * half, p.z + nz * half);
      const raised = smoothstep(0, 0.48, p.deck - p.y);
      const rise = (a.deck - b.deck) / length, bank = (h1 - h2) / (half * 2) * (1 - raised);
      const kind = edge.dotted ? ABSTRACT : p.span ? DECK : LANE;
      const ring = [0, 1].map(side => {
        const offset = (side * 2 - 1) * half;
        const y = (side ? h2 : h1) - p.y;
        const deck = edge.dotted ? Math.max(p.y, p.water, 0.4) + 0.63 : p.deck + y * (1 - raised) + 0.125;
        return mesh.vertex(p.x + nx * offset, deck, p.z + nz * offset,
          rise * nz + bank * nx, 1, -rise * nx + bank * nz,
          kind === LANE ? Math.min(p.d, nodes.at(-1).d - p.d) : p.d, side, kind);
      });
      if (previous) {
        mesh.quad(previous[0], ring[0], ring[1], previous[1]);
        if (p.span && p.span === a.span) decorateBridge(mesh, a, p, p.span.start, p.span.end);
        else if (p.deck > p.y + 0.08 || a.deck > a.y + 0.08) retainApproach(mesh, a, p);
      }
      previous = ring;
    }
  }
  deckContact({ plans, field:roadField, width:coastWidth, height:coastHeight, m, n, ground });
  const roads = slabs.finish(), hidden = links.finish();
  return {
    roadVertices: roads.vertices, roadIndices: roads.indices,
    hiddenConnectionVertices: hidden.vertices, hiddenConnectionIndices: hidden.indices,
    chunkRanges: { chunksX: CHUNKS_X, chunksY: CHUNKS_Z, roads: roads.ranges, hiddenConnections: hidden.ranges },
    bridges, roadField, roadClearance,
  };
}
