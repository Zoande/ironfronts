import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { P, pigment } from './paints.ts';

// A single 8 by 8 sheet. Surface grain follows the material rather than
// the size of the model. The same deterministic source feeds future refits.
const N = 80;
const byte = f => Math.round(Math.max(0, Math.min(255, f)));
const lerp = (a, b, t) => a + (b - a) * t;
const random = (x, y, seed) => {
  let bits = Math.imul(x, 0x5f356495) ^ Math.imul(y, 0x4ab3f5b1) ^ Math.imul(seed + 317, 0x78ed115b);
  bits = Math.imul(bits ^ (bits >>> 16), 0x21f0aaad);
  bits = Math.imul(bits ^ (bits >>> 15), 0x735a2d97);
  return ((bits ^ (bits >>> 15)) >>> 0) / 4294967296;
};
function noise(x, y, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const a = x - x0, b = y - y0;
  const u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
  return lerp(lerp(random(x0, y0, seed), random(x0 + 1, y0, seed), u),
    lerp(random(x0, y0 + 1, seed), random(x0 + 1, y0 + 1, seed), u), v) - .5;
}

export function paintAtlas(directory) {
  const width = N * 8;
  const create = () => new PNG({ width, height: width });
  const enamel = create(), finish = create(), normal = create();
  for (let tile = 0; tile < pigment.length; tile++) {
    const color = pigment[tile];
    const wood = [P.deck, P.teak, P.varnish, P.earth].includes(tile);
    const glass = [P.glass, P.sky, P.glint, P.headlamp].includes(tile);
    const cloth = tile >= P.plaid || [P.canvas, P.web, P.linen].includes(tile);
    const metal = tile >= P.iron && tile <= P.nickel;
    const paint = !wood && !glass && !cloth && !metal && tile >= P.undercoat && tile <= P.mist;
    const rubber = tile <= P.tread;
    const rough = glass ? .24 : metal ? .41 : paint ? .587 : rubber ? .812 : cloth ? .921 : .732;
    const metallic = metal ? .76 : paint ? .164 : .012;
    const rgb = [color >> 16 & 255, color >> 8 & 255, color & 255];
    const heights = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = 4 * ((j + (tile >> 3) * N) * width + (tile % 8) * N + i);
      const sand = random(i, j, tile) - .5;
      const patina = noise(i * .088, j * .088, tile) + .43 * noise(i * .029, j * .029, tile * 7);
      const thread = (i + j) % 2 - .5;
      const grain = wood ? noise(i * .072, j * .576 + Math.sin(i * .14) * .3, tile) : 0;
      const scrape = noise(i * .543, j * .71, 3 * tile) + patina * .656;
      const chip = paint && scrape > .572 ? Math.min(1, (scrape - .572) * 5.2) : 0;
      const wear = chip * .748 + (metal && random(j, i, 9 + tile) > .973 ? .123 : 0);
      const light = 1 + (glass ? .061 : .172) * sand + patina * (cloth ? .167 : .242)
        + (cloth ? thread * .123 : 0) + grain * .416;
      for (let c = 0; c < 3; c++) {
        const base = rgb[c] * light + (glass ? 11 * Math.sin((i + j * .574) * .163) : 0);
        enamel.data[o + c] = byte(lerp(base, [188, 165, 124][c], wear));
      }
      enamel.data[o + 3] = 255;
      finish.data[o] = 255;
      finish.data[o + 1] = byte(255 * (rough + .094 * sand + patina * .18 - wear * .211));
      finish.data[o + 2] = byte(255 * (metallic + wear * .305));
      finish.data[o + 3] = 255;
      heights[j * N + i] = glass ? .01 * patina : sand * .064 + grain * .104 + patina * .09
        - chip * .274 + (cloth ? thread * .041 : 0);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = 4 * ((j + (tile >> 3) * N) * width + (tile % 8) * N + i);
      const h = (x, y) => heights[(y + N) % N * N + (x + N) % N];
      const x = h(i - 1, j) - h(i + 1, j), y = h(i, j - 1) - h(i, j + 1);
      const scale = 127.5 / Math.hypot(x, y, 1);
      normal.data.set([byte(127.5 + x * scale), byte(127.5 + y * scale), byte(127.5 + scale), 255], o);
    }
  }
  for (const [name, png] of Object.entries({ enamel, finish, grain: normal })) {
    writeFileSync(join(directory, name + '.png'), PNG.sync.write(png));
  }
}
