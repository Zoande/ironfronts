import type { Flora } from '../../../unit-art/scene/catalog';
import { M } from '../../shaders/scenery-materials';
import { Kit, type Lod, type Point, TAU, plus, seeded } from './kit';

const polar = (t: number, r: number, y: number): Point => [Math.cos(t) * r, y, Math.sin(t) * r];

/** A low-poly branch skeleton with individually lit, asymmetrical crown
 * masses. The broad silhouette of a species survives the last LOD. */
export function floraMesh(species: Flora, lod: Lod) {
  const b = new Kit(lod);
  const random = seeded(0x2a03 + species.charCodeAt(0) * 594 + species.length * 19);
  const broad = (height: number, spread: number, branches: number, leaf: number, trunk: number,
    habit: 'round' | 'pendulous' | 'flat' | 'slender') => {
    const fork: Point = [0.09, height * (habit === 'flat' ? 0.53 : 0.35), 0.06];
    const flat = habit === 'flat';
    const slender = habit === 'slender';
    const fall = habit === 'pendulous';
    const spire = height * (flat ? 0.81 : slender ? 0.64 : 0.70);
    if (b.medium) {
      b.rod([0, -0.5, 0], fork, height * 0.039, trunk, b.fine ? 7 : 4, height * 0.025);
      b.rod(fork, [-0.12, spire, 0.14], height * 0.027, trunk, b.fine ? 6 : 3, 0.05, false);
    }
    if (b.far) {
      b.oval([0, spire, 0], [spread, height - spire, spread * 0.95], leaf, 5, 2, 0.28);
      return;
    }
    b.oval([-0.12, spire, 0.14], [spread * 0.67, height - spire, spread * 0.69], leaf,
      b.fine ? 9 : 6, b.fine ? 5 : 3, 0.36);
    const count = b.fine ? branches : 3;
    for (let i = 0; i < count; i++) {
      const t = i * 2.4 + (random() - 0.5) * 0.66;
      const shade = random() > 0.75 && leaf === M.leaves ? M.lightLeaf : leaf;
      const r = spread * (0.33 + random() * 0.42);
      const y = spire + (random() - 0.57) * height * (flat ? 0.12 : slender ? 0.45 : 0.32);
      const elbow = polar(t + 0.22, r * 0.67, fork[1] + (y - fork[1]) * 0.45);
      const crown = polar(t, r, y);
      if (b.fine) {
        b.rod(fork, elbow, height * 0.021, trunk, 4, height * 0.012, false);
        b.rod(elbow, crown, height * 0.012, trunk, 4, 0.033, false);
      }
      const lobe = spread * (b.fine ? 0.38 + random() * 0.18 : 0.55);
      const ry = height * (fall ? 0.246 : slender ? 0.191 : flat ? 0.106 : 0.176);
      b.oval(crown, [lobe, ry, lobe * 0.95], shade, b.fine ? 7 : 5, b.fine ? 4 : 2, 0.53, i + 71);
      if (b.fine) {
        const tip = plus(crown, polar(t - 0.28, lobe * 0.68, ry * (fall ? -0.9 : 0.22)));
        b.oval(tip, [lobe * 0.57, ry * (fall ? 1.15 : 0.65), lobe * 0.65], leaf, 5, 3, 0.47, 45 + i);
        const outer = plus(crown, polar(t + 0.83, lobe * 0.86, -ry * 0.28));
        b.oval(outer, [lobe * 0.47, ry * (fall ? 1.42 : 0.45), lobe * 0.47], leaf, 5, 2, 0.42, 3 + i);
      }
    }
    if (b.fine) {
      for (let i = 0; i < 5; i++) b.rod([0, 0.34, 0], polar(i * 1.26, height * 0.081, -0.13),
        height * 0.024, trunk, 4, 0.062, false);
    }
  };

  const conifer = (height: number, radius: number, leaf: number, branches: number, droop: number) => {
    if (b.medium) b.post(0, -0.58, 0, 0.19, height * 0.88, M.bark, b.fine ? 5 : 4, 0.054);
    const levels = b.far ? 2 : b.fine ? branches : 4;
    for (let i = 0; i < levels; i++) {
      const f = i / levels;
      const y = (0.16 + f * 0.72) * height;
      const rise = Math.min(height - y, height * (0.22 + 1 / levels * 0.65));
      const r = radius * (1.0 - f * 0.88);
      const n = b.far ? 4 : b.fine ? 14 : 7;
      const crown: Point = [0.13 * f, y + rise, -0.09 * f];
      const tips: Point[] = [];
      const shoulders: Point[] = [];
      for (let j = 0; j < n; j++) {
        const t = j / n * TAU + 0.78 * i;
        const tip = j % 2 === 0;
        const reach = 1 + (random() - 0.5) * 0.28 - (tip || b.far ? 0 : 0.34);
        tips.push(plus([crown[0], y, crown[2]], polar(t, r * reach, (random() - 0.72) * 0.28 - (tip ? droop : 0))));
        shoulders.push(plus([crown[0], y, crown[2]], polar(t + 0.055, r * 0.56, rise * (0.24 + random() * 0.15))));
      }
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n, outward = polar((j + 0.5) / n * TAU + i * 0.78, 1, 0.23);
        if (b.fine) {
          b.face([tips[j], tips[k], shoulders[k], shoulders[j]], leaf, outward);
          b.face([shoulders[j], shoulders[k], crown], i > levels * 0.69 ? M.leaves : leaf, outward);
          b.face([tips[j], tips[k], [0, y + 0.26, 0]], leaf, [0, -1, 0]);
        } else b.face([tips[j], tips[k], crown], leaf, outward);
      }
    }
  };

  const palm = () => {
    const head: Point = [0.69, 5.35, -0.14];
    if (!b.fine) b.rod([0, -0.4, 0], head, 0.18, M.bark, 4, 0.11, false);
    else {
      let start: Point = [0, -0.45, 0];
      for (let i = 1; i <= 11; i++) {
        const t = i / 11;
        const end: Point = [0.69 * t * t, 5.8 * t - 0.45, -0.14 * t];
        b.rod(start, end, 0.224 - t * 0.089, i % 2 ? M.bark : M.oak, 6, 0.192 - t * 0.087, false);
        start = end;
      }
    }
    const leaves = b.fine ? 15 : b.far ? 5 : 9;
    for (let j = 0; j < leaves; j++) {
      const angle = j * 2.4, reach = 1.93 + 0.69 * random(), rise = random() * 1.4 - 0.61;
      const n = b.fine ? 7 : b.far ? 2 : 3;
      const p = (t: number, side: number): Point => plus(head, plus(
        polar(angle, t * reach + Math.abs(side) * 0.16, Math.sin(t * Math.PI) * 0.74 + rise * t - t * t * 0.53),
        polar(angle + Math.PI / 2, Math.sin(t * Math.PI) * side * 0.39, -Math.abs(side) * 0.15)));
      const leaf = j % 4 === 1 ? M.lightLeaf : M.frond;
      for (let i = 0; i < n; i++) {
        for (const sign of [-1, 1]) {
          const left = i / n, right = (i + 1) / n;
          b.face([p(left, 0), p(right, 0), p(right - 0.012, sign), p(left, sign)], leaf, [0, 1, 0]);
        }
      }
      if (b.fine && j < 5) b.oval(plus(head, polar(angle, 0.23, -0.12)), [0.17, 0.21, 0.17], M.wood, 5, 3);
    }
  };

  switch (species) {
    case 'oak': broad(5.85, 2.52, 9, M.leaves, M.bark, 'round'); break;
    case 'birch': broad(5.7, 1.75, 7, M.lightLeaf, M.chalk, 'slender'); break;
    case 'fir': conifer(7.78, 1.84, M.needle, 8, 0.39); break;
    case 'spruce': conifer(6.45, 2.03, M.bluePine, 6, 0.21); break;
    case 'umbrellaPine': broad(6.01, 2.83, 8, M.needle, M.bark, 'flat'); break;
    case 'cypress': broad(6.9, 0.91, 6, M.needle, M.bark, 'slender'); break;
    case 'poplar': broad(7.1, 1.25, 6, M.lightLeaf, M.chalk, 'slender'); break;
    case 'willow': broad(5.4, 2.65, 10, M.olive, M.bark, 'pendulous'); break;
    case 'rainTree': broad(7.85, 3.78, 11, M.leaves, M.bark, 'flat'); break;
    case 'palm': palm(); break;
    case 'orchard': {
      broad(3.12, 1.58, 6, M.olive, M.bark, 'round');
      if (b.fine) for (let i = 0; i < 12; i++) {
        b.oval(polar(i * 2.4, 1.14, 1.75 + random() * 0.82), [0.10, 0.09, 0.11], M.brass, 4, 2);
      }
      break;
    }
    case 'juniper':
    case 'hedge': {
      const row = species === 'hedge';
      const n = b.far ? 1 : b.fine ? 7 : 3;
      for (let i = 0; i < n; i++) {
        const p: Point = row ? [(i / n - 0.5) * 4.9, 0.4 + random() * 0.27, 0] : polar(i * 2.4, random() * 0.79, 0.33);
        b.oval(p, [row ? 3.7 / n + 0.2 : 0.71, 0.61 + random() * 0.5, 0.69], i % 3 ? M.olive : M.leaves,
          b.fine ? 7 : 5, b.fine ? 4 : 2, 0.46, 22 + i);
      }
      break;
    }
    case 'outcrop': {
      const count = b.fine ? 7 : b.far ? 1 : 3;
      for (let i = 0; i < count; i++) {
        const r = 1.5 / (1 + 0.48 * i);
        const p = polar(2.4 * i, i ? 1.26 + random() * 0.82 : 0, 0.11);
        b.oval(p, [r * 1.15, r * (0.85 + random() * 0.41), r * 0.89], i % 3 ? M.granite : M.block,
          b.fine ? 7 : 5, b.fine ? 3 : 2, 0.69, 15 + i);
      }
      break;
    }
    case 'reeds':
    case 'grass': {
      const reed = species === 'reeds';
      for (let i = 0; i < (b.fine ? 47 : b.far ? 3 : 14); i++) {
        const t = i * 2.4;
        const p = polar(t, 0.92 * Math.sqrt(random()), -0.09);
        const h = (reed ? 1.34 : 0.65) * (0.6 + random() * 0.69);
        const blade = [p, plus(p, polar(t + 1.57, b.fine ? 0.08 : 0.23, 0)), plus(p, polar(t, h * 0.32, h))];
        b.face(blade, i % 5 ? M.moss : M.straw);
        b.face(blade.slice().reverse(), M.undergrowth);
      }
    }
  }
  return b.finish();
}
