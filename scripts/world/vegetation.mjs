import { FLORA } from '../../unit-art/scene/catalog.ts';
import { footprint } from '../../unit-art/scene/plots.ts';
import { local, rng, TAU } from './district-land.mjs';

const index = Object.fromEntries(FLORA.map((name, i) => [name, i]));
const garden = {
  industrial: ['oak', 'birch', 'poplar', 'orchard'],
  mediterranean: ['umbrellaPine', 'cypress', 'cypress', 'orchard'],
  northern: ['spruce', 'birch', 'fir', 'spruce'],
  arid: ['palm', 'palm', 'juniper', 'cypress'],
  tropical: ['palm', 'palm', 'rainTree', 'juniper'],
  eastAsian: ['umbrellaPine', 'willow', 'orchard', 'poplar'],
};
const sets = [
  ['oak', 'oak', 'birch', 'poplar', 'fir', 'oak'],
  ['juniper', 'outcrop', 'juniper', 'palm', 'juniper', 'outcrop'],
  ['umbrellaPine', 'umbrellaPine', 'cypress', 'oak', 'juniper', 'orchard'],
  ['spruce', 'birch', 'fir', 'fir', 'spruce', 'fir'],
  ['rainTree', 'palm', 'palm', 'rainTree', 'rainTree', 'oak'],
  ['oak', 'poplar', 'juniper', 'orchard', 'poplar', 'birch'],
  ['spruce', 'spruce', 'outcrop', 'juniper', 'outcrop', 'fir'],
  ['outcrop', 'juniper', 'outcrop', 'juniper', 'outcrop', 'outcrop'],
  ['outcrop', 'outcrop', 'outcrop', 'outcrop', 'outcrop', 'outcrop'],
];

/** Several distributions deliberately overlap: planted rows, irregular
 * thickets, riverbank vegetation and very small accents on bare slopes. */
export function vegetation(env, towns, options) {
  const { W, H, cell, land, high, normalX, squares, lanes, nx, nz, sx, sz } = env;
  const { width, height, surface, provinceIds, waterwayField, coastField } = options;
  const trees = [], tally = {};
  const blocks = towns.blocks;
  const random = rng(991);
  const gridWidth = Math.ceil(W / 1.77), gridHeight = Math.ceil(H / 1.77);
  const occupied = new Uint8Array(gridWidth * gridHeight);
  const field = (x, z) => (Math.floor(z * height / H) * width + Math.floor(normalX(x) * width / W)) * 4;
  function seed(name, x, z, size = 1, yaw, variation, planted = false) {
    x = normalX(x);
    if (!land(x, z)) return false;
    const slot = Math.floor(z / H * gridHeight) * gridWidth + Math.floor(x / W * gridWidth);
    if (occupied[slot]) return false;
    const fine = name === 'reeds' || name === 'grass' || name === 'juniper';
    const radius = fine ? 0.19 : name === 'outcrop' ? 1.39 : planted ? 0.39 : 0.68;
    const rect = footprint(x, z, name === 'hedge' ? 4.99 * size : 2 * radius * size, 2 * radius * size, yaw ?? 0);
    if (!blocks.free(rect, 0.11) || !squares.free(rect) || !lanes.free(rect, planted ? 0.05 : 0.37)) return false;
    const hill = high(x, z);
    if (hill > (name === 'outcrop' ? 68 : name === 'fir' || name === 'spruce' ? 45 : 34)) return false;
    if (!fine && hill < 0.24) return false;
    occupied[slot] = 1;
    const id = provinceIds[cell(x, z)];
    const shade = variation == null ? random() : Math.max(0, Math.min(1, variation + (random() - 0.5) * 0.39));
    trees.push(x, z, size, index[name], yaw ?? random() * TAU, 0.89 + random() * 0.24, id, shade);
    tally[name] = (tally[name] ?? 0) + 1;
    return true;
  }

  for (const [p, x, z, scale] of towns.planters) {
    const list = garden[p.region];
    seed(list[Math.floor(random() * list.length)], x, z, scale, undefined, undefined, true);
  }
  for (const [p, count] of towns.neighborhoods) {
    if (!count) continue;
    const treesInTown = garden[p.region];
    const radius = p.capital ? 44 : p.urban ? 34 : 19;
    const arid = p.region === 'arid';
    for (let j = 0; j < (p.urban ? 9 : arid ? 2 : 4); j++) {
      const t = TAU * random(), r = radius * (0.83 + random() * 0.61);
      const ox = p.x + Math.cos(t) * r, oz = p.z + Math.sin(t) * r;
      const family = treesInTown[Math.floor(random() * treesInTown.length)];
      const size = 0.68 + random() * 0.44;
      const tint = random(), n = 4 + random() * 7;
      for (let i = 0; i < n; i++) {
        const a = i * 2.4, dist = Math.sqrt(i) * size * 2.86;
        const x = ox + Math.cos(a) * dist, z = oz + Math.sin(a) * dist;
        seed(i % 4 ? family : 'juniper', x, z, size * (0.83 + random() * 0.38), undefined, tint);
      }
    }
    if (arid || p.urban || p.terrainId === 12 || random() < 0.38) continue;
    const yaw = p.yaw + (random() - 0.5) * 0.15;
    const across = (random() < 0.5 ? -1 : 1) * (21 + random() * 14);
    const [ox, oz] = local(p.x, p.z, yaw, across, random() > 0.5 ? -20 : 21);
    for (let i = -2; i <= 2; i++) {
      const [x, z] = local(ox, oz, yaw, i * 4.66, -6.5);
      seed('hedge', x, z, 0.91, yaw, 0.42);
      for (let j = -1; j <= 1; j++) {
        const [tx, tz] = local(ox, oz, yaw, i * 4.41, j * 4.21);
        if (random() > 0.126) seed('orchard', tx, tz, 0.8 + random() * 0.19, undefined, 0.56);
      }
    }
  }

  // Multi-scale blue-noise-like stands. The environment samples use physical
  // distances, so this also works on the denser, non-wrapping European map.
  let largest = 0, forest;
  const step = 27.1;
  for (let iz = 0; iz < H; iz += step) for (let ix = 0; ix < W; ix += step) {
    const x = ix + step * random(), z = iz + step * random();
    if (!land(x, z)) continue;
    const k = field(x, z), terrain = surface[k], biome = surface[k + 1];
    const dry = biome === 1 || biome === 7;
    const cold = biome === 6 || biome === 8;
    const forested = terrain === 3 || biome === 4;
    const density = dry ? 0.105 : cold ? 0.15 : forested ? 0.98 : terrain === 2 ? 0.44 : terrain === 1 ? 0.56 : 0.211;
    if (random() > density) continue;
    const items = sets[biome] ?? sets[0];
    const dominant = terrain === 2 && !dry ? 'fir' : items[Math.floor(random() * items.length)];
    const age = 0.67 + random() * 0.57;
    const clusters = forested ? 4 : terrain === 1 || terrain === 2 ? 2 : 1;
    const start = trees.length;
    for (let n = 0; n < clusters; n++) {
      const dx = x + (random() - 0.5) * 29, dz = z + (random() - 0.5) * 29;
      const count = (forested ? 14 : dry ? 2 : 6) + Math.floor(random() * (forested ? 19 : dry ? 6 : 13));
      const orientation = random() * TAU, shade = random();
      const squeeze = 0.41 + 0.68 * random();
      for (let i = 0; i < count; i++) {
        const t = 2.4 * i + random() * 0.35;
        const dist = (Math.sqrt(i) + random() * 0.61) * (forested ? 2.58 : 2.77);
        const [tx, tz] = local(dx, dz, orientation, Math.cos(t) * dist, Math.sin(t) * dist * squeeze);
        const type = i % 8 === 4 ? 'juniper' : random() < 0.78 ? dominant : items[Math.floor(random() * items.length)];
        seed(type, tx, tz, age * (0.73 + random() * 0.56), undefined, shade);
      }
    }
    if (trees.length - start > largest) { forest = [x, z]; largest = trees.length - start; }
  }

  // Follow the measured water edge, including the little tributaries. The
  // rushes stand at the margin while willow crowns overhang it.
  for (let z = 2; z < nz - 2; z++) for (let x = 2; x < nx - 2; x++) {
    const k = z * nx + x;
    if (!provinceIds[k] || coastField[k * 2] < 147) continue;
    const river = Math.max(waterwayField[2 * k], waterwayField[2 * k + 1]) > 120;
    const shore = coastField[2 * k + 1] > 193;
    if (!river && !shore) continue;
    if (random() > (river ? 0.29 : 0.135) * Math.min(1, sx / 3.2)) continue;
    const dx = (x + 0.5) * sx, dz = (z + 0.5) * sz;
    const biome = surface[field(dx, dz) + 1];
    const species = river ? 'willow' : biome === 4 || biome === 1 ? 'palm' : biome === 2 ? 'umbrellaPine' : 'outcrop';
    const count = river ? 9 : 4;
    for (let j = 0; j < count; j++) {
      const a = TAU * random(), r = (river ? 3.5 : 1.7) + random() * 7.1;
      const name = j % 3 === 0 ? species : river ? 'reeds' : 'grass';
      seed(name, dx + Math.cos(a) * r, dz + Math.sin(a) * r, 0.61 + random() * 0.49);
    }
  }
  // Short, broken windbreaks along a small subset of country roads.
  for (const edge of options.network.edges) {
    if (edge.dotted || edge.length < 48 || random() < 0.44) continue;
    const first = edge.pointOffset, side = random() < 0.5 ? -1 : 1;
    let lastX = Infinity, lastZ = Infinity;
    const stretch = random() * 0.47 + 0.11;
    for (let i = Math.floor(edge.pointCount * stretch); i < edge.pointCount * Math.min(0.94, stretch + 0.49); i++) {
      const j = (first + i) * 2;
      const x = options.centers[j], z = options.centers[j + 1];
      if ((x - lastX) ** 2 + (z - lastZ) ** 2 < 20.25) continue;
      const yaw = Math.atan2(z - options.centers[j - 1], x - env.nearest(options.centers[j - 2], x));
      const [tx, tz] = local(x, z, yaw, 0, side * (5.66 + random() * 0.49));
      const biome = surface[field(tx, tz) + 1];
      if (biome !== 1 && biome < 6) {
        const type = i % 4 === 1 ? biome === 2 ? 'cypress' : 'poplar' : 'hedge';
        if (random() < 0.83) seed(type, tx, tz, 0.77 + random() * 0.16, yaw, 0.57);
      }
      lastX = x; lastZ = z;
    }
  }
  return { trees: new Float32Array(trees), tally, forest };
}
