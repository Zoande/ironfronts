import { STRUCTURES, type Structure } from '../../../unit-art/scene/catalog';
import { M } from '../../shaders/scenery-materials';
import { cargo, fence, foot, lightPost } from './architecture';
import { arcade, courtyard, house, shophouse } from './houses';
import { Kit, type Lod, TAU } from './kit';
import { bathhouse, civic, pagoda, waterTower, windmill } from './landmarks';
import { lighthouse, waterfront } from './waterfront';
import { farm, granary, mill, warehouse } from './workshops';

function cart(b: Kit): void {
  for (const sign of [-1, 1]) {
    const x = 0.94 * sign;
    b.rod([x - 0.107, 0.51, -0.31], [x + 0.107, 0.51, -0.31], 0.56, M.wood, b.fine ? 12 : 6);
    b.box(sign * 0.77, 0.59, -0.32, 0.13, 0.59, 2.26, M.oak);
    b.box(sign * 0.54, 0.41, 0.62, 0.097, 0.13, 1.94, M.wood);
    if (b.medium) {
      b.rod([x, 0.51, -0.31], [x + sign * 0.13, 0.51, -0.31], 0.43, M.coal, b.fine ? 12 : 6);
      if (b.fine) for (let j = 0; j < 8; j++) {
        const a = TAU * j / 8;
        b.rod([x + sign * 0.14, 0.51, -0.31], [x + sign * 0.14, 0.51 + Math.cos(a) * 0.52, -0.31 + Math.sin(a) * 0.51], 0.04, M.fence, 4);
      }
    }
  }
  b.box(0, 0.52, -0.27, 1.56, 0.13, 2.33, M.wood, M.fence, true);
  b.box(0, 0.63, -0.45, 1.41, 0.52, 1.82, M.canvas);
  if (b.medium) {
    for (let i = 0; i < 3; i++) b.oval([0, 1.13, -1.02 + i * 0.63], [0.71, 0.31, 0.37], M.straw, 6, 3, 0.23);
    b.box(0, -0.16, 1.11, 0.146, 0.61, 0.138, M.wood);
  }
}

function bazaar(b: Kit): void {
  foot(b, 0, 0, 6.69, 5.34, 0, M.sand);
  for (const s of [-1, 1]) {
    b.place(s * 1.59, 0, s * 0.56, s * 0.07, 1, () => {
      const n = b.fine ? 7 : 1;
      const paint = s < 0 ? M.red : M.copper;
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n - 0.5) * 2.94;
        const w = 2.94 / n;
        const c = i % 2 ? M.ivory : paint;
        b.face([[x - w / 2, 2.15, 1.42], [x + w / 2, 2.15, 1.42], [x + w / 2, 2.99, 0], [x - w / 2, 2.99, 0]], c);
        b.face([[x + w / 2, 2.15, -1.42], [x - w / 2, 2.15, -1.42], [x - w / 2, 2.99, 0], [x + w / 2, 2.99, 0]], c);
        if (b.medium) b.box(x, 1.98, 1.39, w, 0.18, 0.08, c);
      }
      b.box(0, -0.16, 0.41, 2.63, 1.06, 1.21, M.wood, M.fence);
      if (!b.medium) return;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 1.31, -0.11, sz * 1.29, 0.092, 2.48, 0.091, M.oak);
      for (let j = 0; j < 3; j++) {
        b.box((j - 1) * 0.82, 0.9, 0.61, 0.76, 0.16, 0.67, M.oak);
        b.oval([(j - 1) * 0.82, 1.06, 0.61], [0.35, 0.18, 0.31], [M.red, M.olive, M.brass][j], 6, 3, 0.37);
      }
    });
  }
}

function square(b: Kit): void {
  b.box(0, -0.8, 0, 7.24, 0.89, 7.24, M.block, M.paving);
  b.post(0, 0.08, 0, 2.01, 0.59, M.chalk, b.fine ? 16 : 8);
  b.post(0, 0.66, 0, 1.79, 0.023, M.water, b.fine ? 16 : 8);
  b.post(0, 0.65, 0, 0.37, 1.49, M.chalk, 7, 0.17);
  b.post(0, 1.61, 0, 0.26, 0.39, M.copper, 9, 0.93);
  b.post(0, 1.99, 0, 0.91, 0.023, M.water, 9);
  if (b.medium) {
    b.oval([0, 2.18, 0], [0.26, 0.51, 0.26], M.copper, 7, 4);
    for (const sign of [-1, 1]) {
      lightPost(b, sign * 3.03, 0.08, sign * 3.03);
      b.box(-sign * 1.91, 0.34, sign * 3.06, 2.1, 0.14, 0.54, M.oak, M.fence, true);
      for (const s of [-1, 1]) b.box(-sign * 1.91 + s * 0.77, 0.07, sign * 3.06, 0.104, 0.38, 0.51, M.iron);
    }
  }
}

function garden(b: Kit): void {
  b.box(0, -0.61, 0, 5.31, 0.74, 4.68, M.dirt, M.turf);
  for (const s of [-1, 1]) {
    fence(b, 0, s * 2.12, 4.93, 0.12);
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 1.54;
      b.box(x, 0.09, s * 1.03, 1.24, 0.28, 1.28, M.wood, M.dirt);
      b.oval([x, 0.46, s * 1.03], [0.63, 0.57, 0.61], M.leaves, 5, b.fine ? 4 : 2, 0.4, i);
      if (b.fine) b.oval([x, 0.91, s * 1.03], [0.39, 0.17, 0.42], i === 1 ? M.lightLeaf : M.flower, 6, 3, 0.43);
    }
  }
}

export function townMesh(name: Structure, lod: Lod) {
  const b = new Kit(lod);
  switch (name) {
    case 'cottage': case 'townhouse': case 'shop': case 'villa':
    case 'logHouse': case 'veranda': case 'tenement': case 'cabin': house(b, name); break;
    case 'warehouse': case 'depot': warehouse(b, name === 'depot'); break;
    case 'clockTower': case 'chapel': civic(b, name === 'chapel'); break;
    case 'mill': mill(b); break;
    case 'farm': farm(b); break;
    case 'courtyard': courtyard(b); break;
    case 'shophouse': shophouse(b); break;
    case 'arcade': arcade(b); break;
    case 'bathhouse': bathhouse(b); break;
    case 'pagoda': pagoda(b); break;
    case 'granary': granary(b); break;
    case 'bazaar': bazaar(b); break;
    case 'waterTower': waterTower(b); break;
    case 'lighthouse': lighthouse(b); break;
    case 'quay': case 'wharf': waterfront(b, name === 'quay'); break;
    case 'square': square(b); break;
    case 'cart': cart(b); break;
    case 'stores':
      for (let i = 0; i < 5; i++) cargo(b, (i % 3 - 1) * 1.04, 0, i < 3 ? -0.51 : 0.53, 0.97, 0.94, 0.71, i % 2 ? M.oak : M.canvas);
      cargo(b, -0.47, 0.72, -0.48);
      if (b.medium) for (let i = 0; i < 2; i++) {
        b.post(0.66 + i * 0.67, 0, 0.61, 0.28, 0.92, M.wood, 8);
        for (const h of [0.19, 0.64]) b.post(0.66 + i * 0.67, h, 0.61, 0.301, 0.068, M.iron, 8);
      }
      break;
    case 'windmill': windmill(b); break;
    case 'garden': garden(b); break;
    default: { const never: never = name; throw new Error('Unmodelled plot ' + never); }
  }
  return b.finish(STRUCTURES[name]);
}

export function roadsideMesh(name: 'lamp' | 'barrier' | 'sign', lod: Lod) {
  const b = new Kit(lod);
  if (name === 'lamp') lightPost(b, 0, 0, 0);
  else if (name === 'barrier') {
    fence(b, 0, 0, 2.51, 0, M.wood);
    if (b.far) b.box(0, 0.69, 0, 2.51, 0.14, 0.11, M.oak);
    if (b.fine) for (const s of [-1, 1]) b.box(s * 1.21, 0.82, 0, 0.17, 0.17, 0.16, M.ivory);
  } else {
    b.post(0, -0.24, 0, 0.105, 2.64, M.wood, 6, 0.084);
    b.box(0, 1.47, 0, 1.93, 0.61, 0.16, M.ivory);
    if (b.medium) {
      for (const s of [-1, 1]) {
        b.box(0, 1.53, s * 0.084, 1.82, 0.48, 0.034, M.shutter);
        if (b.fine) for (let i = 0; i < 2; i++) b.box(-0.15, 1.65 + 0.16 * i, s * 0.108, 0.84 + i * 0.23, 0.063, 0.018, M.ivory);
      }
    }
  }
  return b.finish();
}
