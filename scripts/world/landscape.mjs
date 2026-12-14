/**
 * Additional relief for the presentation package only. Run after canonical
 * roads, waterways and navigation have been resolved. Each sample of a
 * route pins the four height texels underneath it. This keeps road beds,
 * river levels and coastal crossings at their exact input heights.
 */
import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { blurField, clamp, distanceToValue, wrap } from './raster.mjs';

function hash(x, y) {
  let h = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x1b873593);
  h = Math.imul(h ^ h >>> 16, 0x85ebca6b);
  h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}

function noise(x, y, period) {
  const u = Math.floor(x), v = Math.floor(y);
  const a = wrap(u, period), b = (a + 1) % period;
  const s = smooth(x - u), t = smooth(y - v);
  return mix(mix(hash(a, v), hash(b, v), s), mix(hash(a, v + 1), hash(b, v + 1), s), t);
}

function smooth(x) {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) { return a + (b - a) * t; }

// Sample the same eroded spurs as the alpine shader down to the
// half-texel offset. Integer repeats around X keep the seam periodic.
export function alpineSampler(worldWidth) {
  const { width, height, data } = PNG.sync.read(readFileSync(new URL('../../public/textures/alpine.png', import.meta.url)));
  const u = Math.max(1, Math.round(.92388 * worldWidth / 672)) / worldWidth;
  const v = Math.round(.38268 * worldWidth / 672) / worldWidth;
  const at = (x, y) => data[(wrap(x,width) + wrap(y,height)*width)*4 + 2] / 255;
  return (x,z) => {
    const a = (x*u + z*v)*width - .5, b = (z*u - x*v)*height - .5;
    const i = Math.floor(a), j = Math.floor(b);
    return mix(mix(at(i,j),at(i+1,j),a-i),mix(at(i,j+1),at(i+1,j+1),a-i),b-j);
  };
}

export function sculptLandscape({ heights, surface, width, height, worldWidth, worldHeight, roads, waterways }) {
  const pins = new Uint8Array(heights.length);
  const rugged = new Float32Array(heights.length);
  const step = worldWidth / width;
  for (let i = 0; i < heights.length; i++) {
    const terrain = surface[i * 4];
    if (!surface[i * 4 + 3] || terrain === 4 || heights[i] < 1.6) pins[i] = 1;
    rugged[i] = terrain === 2 ? 1 : terrain === 1 ? 0.32 : terrain === 3 ? 0.08 : 0;
  }
  function pinMesh(data, stride) {
    for (let i = 0; i < data.length; i += stride) {
      const x = wrap(Math.floor(data[i] / step - 0.5), width);
      const y = clamp(Math.floor(data[i + (stride === 2 ? 1 : 2)] / worldHeight * height - 0.5), 0, height - 1);
      const row = y * width, next = Math.min(height - 1, y + 1) * width;
      pins[row + x] = pins[row + (x + 1) % width] = 1;
      pins[next + x] = pins[next + (x + 1) % width] = 1;
    }
  }
  pinMesh(roads, 2);
  pinMesh(waterways, 10);
  const distance = distanceToValue(pins, width, height, 1);
  const smoothed = blurField(rugged, width, height, Math.max(2, Math.round(15 / step)), 2);
  const alpine = alpineSampler(worldWidth);
  const phase = Math.max(1,Math.round(worldWidth / 291));
  const clearance = Float32Array.from(distance, d => smooth(d * step / 26));
  const gate = blurField(clearance, width, height, Math.max(1, Math.round(7 / step)));
  for (let i = 0; i < heights.length; i++) {
    if (pins[i]) continue;
    const k = smoothed[i], altitude = heights[i];
    const x = (i % width + .5) * step;
    const z = (Math.floor(i / width) + .5) * worldHeight / height;
    const ridge = alpine(x, z);
    const uplift = noise(x / worldWidth * phase, z / worldWidth * phase, phase);
    const heightGain = (1.38 + 4.5 * k + 42 * k * k) * (.35 + .65 * smooth((altitude - 3) / 18));
    // Keep the road bed flat without turning the bisector between two
    // routes into a straight ridge. Drainage determines the local profile.
    const relief = Math.max(.038, ridge * 1.14 + uplift * .36 - .33);
    const toe = smooth(distance[i] * step / 14);
    heights[i] += heightGain * (.064 + relief * relief) * toe * (.19 + .81 * gate[i]);
  }
}

// Base colours before sunlight and material grain. Both renderers use this
// same map. Bake the large forms and crevice shading once per world.
const meadow = [
  [145, 153, 85], [218, 179, 116], [177, 161, 88], [111, 139, 94], [79, 133, 72],
  [165, 163, 86], [147, 151, 129], [226, 189, 132], [212, 219, 217],
];
const canopy = [[62, 100, 58], [91, 112, 60], [86, 109, 55], [47, 86, 68], [48, 98, 56]];
const granite = [124, 120, 110], scree = [169, 144, 114], snow = [237, 241, 238];
const warmEarth = [187, 157, 107], stone = [169, 152, 126], beach = [225, 203, 151];

export function paintLandscape({ data, heights, surface, width, height, worldWidth, coastField, coastWidth, coastHeight }) {
  const step = worldWidth / width, period = Math.round(worldWidth / 190);
  const planes = [];
  for (let c = 0; c < 3; c++) planes.push(new Float32Array(heights.length));
  const coverage = new Float32Array(heights.length);
  for (let i = 0; i < heights.length; i++) {
    if (!surface[i * 4 + 3]) continue;
    const x = i % width, y = Math.floor(i / width);
    const u = (x + 0.5) / width, v = (y + 0.5) / height;
    const terrain = surface[i * 4], biome = surface[i * 4 + 1];
    const dry = biome === 1 || biome === 7;
    const cold = biome === 6 || biome === 8;
    const altitude = heights[i];
    const nx = heights[y * width + wrap(x - 1, width)] - heights[y * width + wrap(x + 1, width)];
    const nz = heights[Math.max(0, y - 1) * width + x] - heights[Math.min(height - 1, y + 1) * width + x];
    const slope = Math.hypot(nx, nz) / (step * 2);
    const basin = clamp(-(heights[y * width + wrap(x - 1, width)] + heights[y * width + wrap(x + 1, width)]
      + heights[Math.max(0, y - 1) * width + x] + heights[Math.min(height - 1, y + 1) * width + x] - 4 * altitude) / step, -1, 1);
    const broad = noise(u * period, y / width * period, period);
    const mottled = noise(u * period * 6, y / width * period * 6, period * 6);
    const fine = hash(x, y);
    const light = 0.84 + broad * 0.16 + mottled * 0.10 + fine * 0.03 + basin * 0.18;
    const woods = terrain === 3 ? 0.84 : (terrain === 1 && !dry ? smooth((mottled - 0.5) * 3) * 0.38 : 0);
    const rock = smooth((slope - 0.14) * 2.6 + (terrain === 2 ? 0.33 : 0) + (mottled - 0.5) * 0.42);
    const snowLine = (cold ? 21 : biome === 3 ? 30 : dry ? 57 : 43) + (broad - 0.5) * 20;
    const ice = Math.max(biome === 8 ? 0.94 : 0,
      smooth((altitude + (fine - 0.5) * 7 - snowLine) / 12) * (1 - smooth((slope - 0.52) * 1.45)));
    const coast = (Math.floor(v * coastHeight) * coastWidth + Math.floor(u * coastWidth)) * 2;
    const sand = coastField[coast + 1] / 255 * (1 - smooth((altitude - 1.5) / 4));
    for (let c = 0; c < 3; c++) {
      let tint = meadow[biome][c];
      if (!dry && !cold) tint = mix(tint, warmEarth[c], smooth((broad + mottled * 0.25 - 0.42) * 1.8) * 0.55);
      tint = mix(tint, (canopy[biome] ?? canopy[0])[c], woods);
      tint = mix(tint, (dry ? scree : granite)[c], rock);
      if (terrain === 4) tint = mix(tint, stone[c], 0.78);
      tint = mix(tint, beach[c], sand * 0.91);
      tint = mix(tint, snow[c], ice);
      planes[c][i] = tint * light;
    }
    coverage[i] = 1;
  }
  // Soften the biome edge across several texels. Normalising by coverage
  // extends the land colour under the surf and prevents a black coast seam.
  const radius = Math.max(1, Math.round(10 / step));
  const weight = blurField(coverage, width, height, radius);
  for (let c = 0; c < 3; c++) {
    const plane = planes[c];
    const softened = blurField(plane.slice(), width, height, radius);
    for (let i = 0; i < plane.length; i++) {
      if (!weight[i]) continue;
      const local = surface[i * 4 + 3] ? (surface[i * 4] === 2 ? 0.78 : 0.36) : 0;
      data[4 * i + c] = Math.round(clamp(mix(softened[i] / weight[i], plane[i], local), 0, 255));
    }
  }
}

// A soft shelf distance for cartographic contours. The signed, high-resolution
// bank field is still used for the actual coast and the surf line.
export function shelfDistance(land, width, height) {
  const dist = distanceToValue(land, width, height, 1);
  const smoothField = blurField(dist.slice(), width, height, 2, 2);
  for (let i = 0; i < dist.length; i++) {
    if (land[i]) continue;
    dist[i] = mix(dist[i], smoothField[i], smooth((dist[i] - 0.6) / 4));
  }
  return dist;
}
