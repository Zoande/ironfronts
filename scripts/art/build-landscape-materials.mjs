/**
 * Generate seamless, mip-safe detail maps for the campaign. No random state is
 * shared with the world builder. Regenerate with node scripts/art/build-landscape-materials.mjs.
 */
import { writeFile } from 'node:fs/promises';
import { PNG } from 'pngjs';
import { alpine } from './alpine.mjs';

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
function farm(u, v, x, y, survey) {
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
  const orchard = hash(a, b, parcel + 100) < 0.09;
  // R follows the hedge, G chooses a planting direction and B encodes
  // cereal, pasture or orchard. These drive both the ground and the stems.
  if (survey) return [Math.max(hedge, verge * 0.58),
    (lots > strips) !== across ? 1 : 0, orchard ? 1 : ground[0] > ground[1] ? 0.7 : 0.15];
  const tree = orchard ? Math.pow(Math.max(Math.sin(tau * m * 11) * Math.sin(tau * n * 13), 0), 0.56) : 0;
  const shade = 0.996 + (mottling - 0.5) * 0.37 + (grit - 0.5) * 0.12 + detail * 0.078 - tree * 0.31;
  return ground.map((c, i) => mix(mix(c * shade, [111, 101, 48][i], verge),
    [56, 76, 35][i] * (0.53 + grit), hedge) / 255);
}
await generate('cropland', farm);
await generate('field-divisions', (u,v,x,y) => farm(u,v,x,y,true));

// R/G are two independent signed cloud bands, B is a finer, ridged rock
// mask. The same channels drive variations in the undergrowth and surf.
await generate('weathering', (u, v) => {
  const a = fractal(u, v, 4, 5, 118, 7, 0.58);
  const b = fractal(u, v, 5, 4, 25, 6, 0.61);
  const rock = fractal(u + a * 0.12, v - b * 0.16, 17, 18, 30, 5, 0.64);
  return [(a - 0.5) * 1.54 + 0.5, (b - 0.5) * 1.52 + 0.5, 1 - Math.abs(rock - 0.48) * 4.1];
});

// The wave tile is a spectrum of traveling waves with periodic integer
// wave vectors. Redistribute energy along the wind, keeping crossing trains.
// A shared displacement height and its central differences keep reflected
// clouds, whitecaps and sun glitter on the same facets.
const wind = new Float32Array(size * size);
for (let i=0; i<128; i++) {
  const scale=7+Math.pow(hash(i,43),1.71)*91;
  const angle=(hash(i,55)+hash(i,91)-1)*1.62+(i%6===0?1.26:0);
  const kx=Math.round(Math.cos(angle)*scale), ky=Math.round(Math.sin(angle)*scale);
  const phase=hash(i,67)*tau;
  const amp=Math.pow(15/scale,1.15);
  const steps=new Float32Array(size);
  for(let n=0; n<size; n++) steps[n]=Math.sin(phase+tau*n/size)*amp;
  for(let y=0; y<size; y++) for(let x=0; x<size; x++) {
    wind[y*size+x]+=steps[(x*kx+y*ky)&(size-1)];
  }
}
let variance=0;
for(const w of wind)variance+=w*w;
const rms=Math.sqrt(variance/wind.length);
for(let i=0; i<wind.length; i++) {
  const z=wind[i]/rms;
  wind[i]=z+0.094*(z*z-1);
}
function at(x, y) { return wind[mod(y, size) * size + mod(x, size)]; }
await generate('wind-waves', (u, v, x, y) => [
  0.5+(at(x-1,y)-at(x+1,y))*0.37,
  0.5+(at(x,y-1)-at(x,y+1))*0.395,
  0.5+at(x,y)*0.197,
]);

// Slopes are averaged in mip space. B stores cavity and albedo, never a
// painted highlight. Daylight and shadows can move across every brush mark.
async function relief(name, strength, sample, paint) {
  const height = new Float32Array(size * size), light = new Float32Array(size * size);
  const index = (x,y) => mod(x, size) + mod(y, size) * size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [h, l] = sample((x + 0.5) / size, (y + 0.5) / size, x, y);
    height[index(x,y)] = h;
    light[index(x,y)] = l;
  }
  paint?.(height, light, index);
  const h = (x,y) => height[index(x,y)];
  await generate(name, (u,v,x,y) => {
    const dx = (h(x-1,y) - h(x+1,y)) * strength, dy = (h(x,y-1) - h(x,y+1)) * strength;
    const intensity = 0.5 / Math.hypot(dx, dy, 1);
    return [0.5 + dx * intensity, 0.5 + dy * intensity, light[index(x,y)]];
  });
}

// Brush with a bent, tapered nib. Lay down the heavier clumps together
// and scatter the finer straw on top. Wrap each stroke through the tile.
await relief('sward', 2.4, (u,v) => {
  const patch = fractal(u,v,8,7,9,6,0.67);
  return [patch * 0.49, 0.26 + (patch - 0.5) * 0.51];
}, (height, light, index) => {
  for (let i=0; i<6800; i++) {
    const ox = hash(i,11)*size, oy = hash(i,8)*size, direction = noise(ox/size,oy/size,11,14,41)*tau;
    const tint = hash(i,21)*0.27;
    for (let j=0; j<12; j++) {
      const seed=i*12+j;
      const startX=ox+hash(seed,31)*7, startY=oy+hash(seed,82)*7;
      const angle=direction+(hash(seed,35)-0.5)*3.65, dx=Math.sin(angle), dy=Math.cos(angle);
      const n=2+Math.floor(hash(seed,75)*6), lift=hash(seed,15);
      for (let k=0; k<=n; k++) {
        const t=k/n, w=0.4+1.4*(1-t)*lift, bow=t*t*1.35;
        const x=startX+dx*k-dy*bow, y=startY+dy*k+dx*bow;
        for (let a=Math.floor(x-w); a<=x+w; a++) for (let b=Math.floor(y-w); b<=y+w; b++) {
          const pixel=index(a,b), alpha=clamp(w-Math.hypot(a-x,b-y)+0.4);
          height[pixel]=mix(height[pixel],0.27+lift*0.36+t*0.13,alpha);
          light[pixel]=mix(light[pixel],0.14+tint+lift*0.41+t*0.18,alpha);
        }
      }
    }
  }
});

// Distorted cellular edges form seams in exposed strata and the faces
// of much smaller stones. The hash wraps while positions stay unwrapped.
function facets(u,v,nx,ny,seed) {
  const x = u*nx, y = v*ny;
  let f1 = 10, f2 = 10, face = 0, sx = 0, sy = 0;
  for (let j=Math.floor(y)-1; j<=Math.floor(y)+1; j++) {
    for (let i=Math.floor(x)-1; i<=Math.floor(x)+1; i++) {
      const a=mod(i,nx), b=mod(j,ny);
      const dx=x-i-0.1-hash(a,b,seed)*0.8, dy=y-j-0.1-hash(a,b,seed+1)*0.8;
      const d=dx*dx+dy*dy;
      if (d>=f2) continue;
      if (d>f1) { f2=d; continue; }
      f2=f1; f1=d;
      sx=dx; sy=dy; face=hash(a,b,seed+2);
    }
  }
  return { dist:Math.sqrt(f1), edge:Math.sqrt(f2)-Math.sqrt(f1), face, sx, sy };
}
await relief('scree', 2.8, (u,v,x,y) => {
  const gravel=facets(u,v,62,63,131);
  const chips=facets(u,v,138,133,4);
  const grit=hash(x,y,333)-0.5;
  const pits=fractal(u,v,8,9,242,5,0.62);
  const pebble=smooth((0.42-gravel.dist)*5)*smooth(gravel.edge*6)*smooth((gravel.face+pits-0.99)*4);
  const chip=smooth((0.48-chips.dist)*4)*(0.4+0.6*chips.face);
  const tone=0.28+pits*0.31+grit*0.20+pebble*(0.6*gravel.face-0.18)+chip*0.16;
  return [pits*0.30+grit*0.08+pebble*0.37+chip*0.19,tone];
});
await relief('setts', 3.2, (u,v,x,y) => {
  // Short, hand-split stone pavers staggered by half a course.
  const wear=fractal(u,v,33,32,49,4,0.64);
  const n=fractal(u,v,4,5,82,5,0.74);
  const b=v*22+(wear-0.5)*0.106;
  const a=u*14+(Math.floor(b)%2)*0.5+(n-0.5)*0.068+(wear-0.5)*0.082;
  const variation=hash(mod(Math.floor(a),14),mod(Math.floor(b),22));
  const dx=mod(a,1)-0.5, dy=mod(b,1)-0.5;
  const edge=Math.min((0.5-Math.abs(dx))*1.6,0.5-Math.abs(dy))-
    Math.max(0,Math.abs(dx)+Math.abs(dy)-0.78)*0.38;
  const height=smooth((edge-0.01)*9.4);
  const v1=0.73+variation*0.19-dx*dx*0.45-dy*dy*0.21+(wear-0.5)*0.34;
  return [height*v1*0.45,0.105+height*(v1-0.30)*0.74+(n-0.5)*0.36+(hash(x,y,1)-0.5)*0.12];
});
await relief('strata', 4.1, (u,v,x,y) => {
  const up = u+0.093*(fractal(u,v,3,4,41,7,0.51)-0.5);
  const vp = v+0.07*Math.sin(tau*u)+0.129*(fractal(u,v,4,3,117,6,0.57)-0.5);
  const slab=facets(up,vp,5,8,52), shard=facets(up,vp,17,26,22);
  const face=0.45*slab.face+0.21*slab.sx+0.33*slab.sy;
  const joint=smooth(slab.edge*3.1), fissure=smooth(shard.edge*4.3);
  const grain=fractal(up,vp,43,59,191,4,0.68)-0.5;
  const h=joint*0.26+face+fissure*0.16+grain*0.12+shard.face*0.16;
  return [h,0.12+joint*0.19+fissure*0.11+face*0.33+grain*0.47+shard.face*0.108+(hash(x,y)-0.5)*0.073];
});

// R is the network of thinning foam membranes, G is the bubble spray,
// B is light focused by shallow wavelets. Shared by shore and ship wakes.
await generate('whitewater', (u,v,x,y) => {
  const a=fractal(u,v,8,7,532,5,.65);
  const b=fractal(u,v,7,8,431,5,.64);
  const up=u+.1*(a-.5), vp=v+.12*(b-.5);
  const foam=facets(up,vp,17,14,92);
  const bubbles=facets(up,vp,53,49,421);
  const grit=hash(x,y,153);
  const water=facets(u+(a-.5)*.043,v+(b-.5)*.057,11,12,712);
  return [
    (1-smooth(foam.edge*4.5))*.69+(1-smooth(4.2*bubbles.edge))*.37+(grit-.5)*.21,
    (bubbles.face*.39+a*.61)*1.19-.11+(grit-.5)*.32,
    1-smooth(water.edge*5.64),
  ];
});

await generate('alpine', alpine(size, noise, fractal));
