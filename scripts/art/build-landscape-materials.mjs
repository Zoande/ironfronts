/**
 * Generate seamless, mip-safe detail maps for the campaign. No random state is
 * shared with the world builder. Regenerate with node scripts/art/build-landscape-materials.mjs.
 */
import { writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';

const size = 512;
const tau = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = t => Math.max(0, Math.min(1, t));
const mod = (x, n) => (x % n + n) % n;
const smooth = t => (t = clamp(t), t * t * (3 - 2 * t));
function hash(x, y, seed = 0) {
  let n = Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x1b873593) ^ Math.imul(seed, 0x6c8e9cf5);
  n = Math.imul(n ^ n >>> 16, 0x85ebca6b);
  n = Math.imul(n ^ n >>> 13, 0xc2b2ae35);
  return ((n ^ n >>> 16) >>> 0) / 4294967296;
}

function noise(u, v, nx, ny, seed) {
  const x = u * nx, y = v * ny;
  const i = Math.floor(x), j = Math.floor(y);
  const a = mod(i, nx), b = (a + 1) % nx;
  const c = mod(j, ny), d = (c + 1) % ny;
  const s = smooth(x - i);
  return mix(mix(hash(a, c, seed), hash(b, c, seed), s),
    mix(hash(a, d, seed), hash(b, d, seed), s), smooth(y - j));
}

function fractal(u, v, nx, ny, seed, count, gain) {
  let amplitude = 1, total = 0, value = 0;
  for (let k = 0; k < count; k++) {
    value += noise(u, v, nx, ny, seed + k) * amplitude;
    total += amplitude;
    amplitude *= gain;
    nx *= 2;
    ny *= 2;
  }
  return value / total;
}

async function generate(name, pixel) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const channels = pixel((x + 0.5) / size, (y + 0.5) / size, x, y);
      for (let c = 0; c < 3; c++) png.data[i + c] = Math.round(clamp(channels[c]) * 255);
      png.data[i + 3] = 255;
    }
  }
  await writeFile(new URL('../../public/textures/' + name + '.png', import.meta.url),
    PNG.sync.write(png, { colorType: 2 }));
}

// Survey strips. Each larger holding is cut at a different angle into two
// to five plots. Break up straight lines with meandering paths and banks.
const fields = [
  [204, 157, 72], [122, 147, 60], [165, 163, 63], [214, 174, 87], [183, 142, 70],
  [135, 146, 60], [112, 132, 59], [180, 122, 72], [170, 161, 77], [153, 165, 80],
  [98, 125, 58], [170, 154, 77], [201, 168, 102], [141, 118, 72], [110, 142, 72],
];
await generate('cropland', (u, v, x, y) => {
  const mottling = fractal(u, v, 14, 14, 35, 5, 0.68);
  const grit = hash(x, y);
  const px = u * 7 + 0.31 * Math.sin(tau * (v + 0.13)) + 0.18 * Math.sin(tau * (2 * v - u))
    + 0.1 * (noise(u, v, 8, 8, 94) - 0.5);
  const py = v * 8 + 0.29 * Math.sin(tau * (u - v * 2)) + 0.095 * Math.sin(tau * (3 * u + v))
    + 0.16 * (noise(u, v, 9, 9, 69) - 0.5);
  const row = Math.floor(py);
  const localX = px + hash(0, mod(row, 8));
  const col = Math.floor(localX);
  const a = mod(col, 7), b = mod(row, 8);
  const across = hash(a, b, 2) > 0.46;
  const m = across ? localX - col : py - row;
  const n = across ? py - row : localX - col;
  const strips = 1 + Math.floor(hash(a, b, 7) * 3);
  const offset = (hash(a, b, 8) - 0.5) * 0.27;
  const local = (m + offset * n * 4 * m * (1 - m)) * strips;
  const strip = Math.floor(local);
  const lots = 1 + Math.floor(hash(a, b, 10 + strip) * 2.67);
  const d = n * lots;
  const sub = Math.floor(d);
  const parcel = 100 + strip * 4 + sub;
  const ground = fields[Math.floor(hash(a, b, parcel) * fields.length)];
  const s = local - strip, t = d - sub;
  const detail = Math.sin(tau * (lots > strips ? d * 9 : local * 9));
  const edge = Math.min(Math.min(s, 1 - s) / strips, Math.min(t, 1 - t) / lots) * 68;
  const track = Math.min(m, n, 1 - m, 1 - n) * 68;
  const verge = 1 - smooth((edge - 0.45 - (grit - 0.5) * 0.5) * 1.15);
  const hedge = (1 - smooth((track - 0.8 - grit) * 0.68)) * smooth((mottling - 0.25) * 4);
  const orchard = hash(a, b, parcel + 100) < 0.17;
  const tree = orchard ? Math.pow(Math.max(Math.sin(tau * m * 11) * Math.sin(tau * n * 13), 0), 0.56) : 0;
  const shade = 0.996 + (mottling - 0.5) * 0.37 + (grit - 0.5) * 0.12 + detail * 0.078 - tree * 0.48;
  return ground.map((c, i) => mix(mix(c * shade, [111, 101, 48][i], verge),
    [56, 76, 35][i] * (0.53 + grit), hedge) / 255);
});

// R/G are two independent signed cloud bands, B is a finer, ridged rock
// mask. The same channels drive variations in the undergrowth and surf.
await generate('weathering', (u, v) => {
  const a = fractal(u, v, 4, 5, 118, 7, 0.58);
  const b = fractal(u, v, 5, 4, 25, 6, 0.61);
  const rock = fractal(u + a * 0.12, v - b * 0.16, 17, 18, 30, 5, 0.64);
  return [(a - 0.5) * 1.54 + 0.5, (b - 0.5) * 1.52 + 0.5, 1 - Math.abs(rock - 0.48) * 4.1];
});

// Short-crested wind waves with the long axis across the breeze. Sample
// opposing scrolling scales in the water shader to avoid a translating sheet.
const wind = new Float32Array(size * size);
for (let y = 0; y < size; y++) {
  for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const choppy = v + 0.038 * fractal(u, v, 13, 11, 12, 4, 0.6);
    wind[y * size + x] = fractal(u, choppy, 17, 38, 29, 4, 0.56)
      + 0.12 * Math.sin(tau * (choppy * 16 + u * 3))
      + 0.08 * Math.cos(tau * (v * 34 - u * 17) + choppy * tau * 3);
  }
}
function at(x, y) { return wind[mod(y, size) * size + mod(x, size)]; }
await generate('wind-waves', (u, v, x, y) => [
  0.5 + (at(x - 1, y) - at(x + 1, y)) * 2.3,
  0.5 + (at(x, y - 1) - at(x, y + 1)) * 1.62,
  0.5 + (at(x, y) - 0.5) * 1.76,
]);
