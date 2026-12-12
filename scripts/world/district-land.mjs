import { sampleHeight, unwrapNear, wrap } from '../infrastructure/common.mjs';
import { footprint, overlaps } from '../../unit-art/scene/plots.ts';

export const TAU = Math.PI * 2;

export function rng(seed) {
  let bits = Math.imul(seed + 1741, 0x9e3779b1) ^ 0x28a109cf;
  return () => {
    bits ^= bits << 13; bits ^= bits >>> 17; bits ^= bits << 5;
    return (bits >>> 0) / 4294967296;
  };
}

export function local(x, z, angle, across, forward) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return [x + c * across - s * forward, z + s * across + c * forward];
}

export function regionOf(province, worldWidth, worldHeight) {
  const tag = province.visualBiome;
  const x = province.center[0] / worldWidth, z = province.center[1] / worldHeight;
  if (tag === 'Arctic' || tag === 'Tundra') return 'northern';
  if (tag === 'Desert' || tag === 'Sand Dunes') return 'arid';
  if (tag === 'Jungle') return 'tropical';
  // Large islands in the Pacific are in a different climate belt.
  if (worldWidth > 9000 && x > 0.735 && z >= 0.245 && z < 0.481) return 'eastAsian';
  if (tag === 'Boreal' || z < 0.18) return 'northern';
  if (tag === 'Mediterranean') return 'mediterranean';
  if (worldWidth > 9000 && z > 0.48 && z < 0.69) return 'tropical';
  return 'industrial';
}

/** Fixed cell width chosen to fit a street block. Use a whole number of
 * cells so an address and its copy across the seam have the same neighbors. */
export function lots(worldWidth, wrapX) {
  const bins = new Map(), columns = Math.ceil(worldWidth / 22), step = worldWidth / columns;
  const key = (x, z) => z * columns + (wrapX ? wrap(x, columns) : x);
  function add(rect) {
    const { x, z, rx, rz } = rect;
    for (let j = Math.floor((z - rz) / step); j <= Math.floor((z + rz) / step); j++) {
      for (let i = Math.floor((x - rx) / step); i <= Math.floor((x + rx) / step); i++) {
        const k = key(i, j);
        let bin = bins.get(k);
        if (!bin) { bin = []; bins.set(k, bin); }
        bin.push(rect);
      }
    }
  }
  function free(rect, padding = 0) {
    const { x, z } = rect;
    const rx = rect.rx + padding, rz = rect.rz + padding;
    for (let j = Math.floor((z - rz) / step); j <= Math.floor((z + rz) / step); j++) {
      for (let i = Math.floor((x - rx) / step); i <= Math.floor((x + rx) / step); i++) {
        const bin = bins.get(key(i, j));
        if (!bin) continue;
        for (const other of bin) {
          const dx = (wrapX ? unwrapNear(other.x, x, worldWidth) : other.x) - x;
          if (overlaps(rect, other, padding, dx)) return false;
        }
      }
    }
    return true;
  }
  return { add, free };
}

export function districtLand(options) {
  const { worldWidth: W, worldHeight: H, wrapX, heights, width, height,
    provinceIds, coastField, waterwayField, coastWidth: nx, coastHeight: nz, network, centers } = options;
  const sx = W / nx, sz = H / nz;
  const cell = (x, z) => {
    if (z < 0 || z >= H || (!wrapX && (x < 0 || x >= W))) return -1;
    return Math.floor(z / sz) * nx + wrap(Math.floor(x / sx), nx);
  };
  const high = (x, z) => sampleHeight(heights, width, height, W, H, x, z);
  const channel = i => waterwayField[i * 2] > 51 || waterwayField[i * 2 + 1] > 67;
  const land = (x, z, id) => {
    const i = cell(x, z);
    return i >= 0 && provinceIds[i] > 0 && (id === undefined || provinceIds[i] === id + 1)
      && coastField[i * 2] >= 146 && !channel(i);
  };
  const wet = (x, z) => {
    const i = cell(x, z);
    return i >= 0 && !provinceIds[i] && coastField[i * 2] < 128 && !channel(i);
  };
  const normalX = x => wrapX ? wrap(x, W) : x;
  const nearest = (x, ref) => wrapX ? unwrapNear(x, ref, W) : x;
  const lanes = lots(W, wrapX), squares = lots(W, wrapX);
  const streets = new Map();
  const addApproach = (i, end, inc, dotted) => {
    const x = centers[2 * i], z = centers[2 * i + 1];
    let j = i;
    while (j !== end && Math.abs(centers[2 * j] - x) + Math.abs(centers[2 * j + 1] - z) < 16) j += inc;
    const angle = Math.atan2(centers[2 * j + 1] - z, nearest(centers[2 * j], x) - x);
    const id = provinceIds[cell(x, z)] - 1;
    if (!streets.has(id)) streets.set(id, []);
    streets.get(id).push({ angle, dotted, x, z });
  };

  // Pin clean lanes for the entire authored route, including the undisplayed
  // connections. This pass only reads the movement graph.
  for (const edge of network.edges) {
    if (edge.pointCount < 2) continue;
    const first = edge.pointOffset, end = first + edge.pointCount - 1;
    addApproach(first, end, 1, edge.dotted);
    addApproach(end, first, -1, edge.dotted);
    let x = centers[first * 2], z = centers[first * 2 + 1];
    for (let i = first + 1; i <= end; i++) {
      const px = nearest(centers[i * 2], x), pz = centers[i * 2 + 1];
      const length = Math.hypot(px - x, pz - z);
      if (i !== end && length < 7.5) continue;
      const yaw = Math.atan2(pz - z, px - x);
      lanes.add(footprint(normalX((px + x) / 2), (pz + z) / 2, length + 0.56, 7.08, yaw));
      x = px; z = pz;
    }
  }
  const shores = new Map(), riverbanks = new Map();
  for (let i = nx; i < provinceIds.length - nx; i++) {
    const id = provinceIds[i] - 1;
    if (id < 0) continue;
    if (provinceIds[i - 1] && provinceIds[i + 1] && provinceIds[i - nx] && provinceIds[i + nx]) continue;
    if (i % nx === 0 || i % nx === nx - 1) continue;
    if ([i - nx, i - 1, i + 1, i + nx].some(j => !provinceIds[j] && channel(j))) {
      if (!riverbanks.has(id)) riverbanks.set(id, []);
      riverbanks.get(id).push(i);
    }
    if (channel(i)) continue;
    if (!shores.has(id)) shores.set(id, []);
    shores.get(id).push(i);
  }
  const dryFootprint = (box, id, tolerance = 1.15, strict = false) => {
    if (!land(box.x, box.z, id)) return false;
    const f = high(box.x, box.z);
    const nu = Math.max(1, Math.ceil(box.u / (0.77 * sx)));
    const nv = Math.max(1, Math.ceil(box.v / (0.77 * sz)));
    for (let i = -nu; i <= nu; i++) {
      const u = i * box.u / nu;
      for (let j = -nv; j <= nv; j++) {
        const v = j * box.v / nv;
        const x = box.x + box.c * u - box.s * v;
        const z = box.z + box.s * u + box.c * v;
        if (!land(x, z, strict ? id : undefined)) return false;
        if ((i === -nu || i === nu || j === -nv || j === nv) && Math.abs(high(x, z) - f) > tolerance) return false;
      }
    }
    return true;
  };
  // A capital often occupies only a few ID texels. Its built-up fringe
  // can continue slightly into the countryside without stealing another
  // settlement's land. Gates and services favor the source province.
  const centres = new Map(options.provinces.map(p => [p.id, p.center]));
  function inFringe(p, x, z, reach = 33) {
    const id = provinceIds[cell(x, z)] - 1;
    if (id === p.id) return true;
    if (id < 0 || !centres.has(id)) return false;
    const dist = (nearest(x, p.x) - p.x) ** 2 + (z - p.z) ** 2;
    const [cx, cz] = centres.get(id);
    return dist < reach * reach && dist < (nearest(x, cx) - cx) ** 2 + (z - cz) ** 2;
  }
  function city(p) {
    const [x, z] = p.center;
    // Use the canonical center texel, as the game does. A small enclave
    // can have a different classification from its metadata terrain ID.
    const at = (Math.floor(z / H * height) * width + Math.floor(x / W * width)) * 4;
    const urban = options.campaignSurface ? options.campaignSurface[at + 3] > 0 && options.campaignSurface[at] === 4
      : p.terrainId === 14;
    const capital = options.capitalProvinceIds.has(p.id);
    const spokes = (streets.get(p.id) ?? []).filter(a => Math.hypot(nearest(a.x, x) - x, a.z - z) < 8);
    if (!spokes.length) spokes.push({ angle: (p.id * 2.4) % TAU, dotted: false, x, z });
    spokes.sort((a, b) => +a.dotted - +b.dotted || a.angle - b.angle);
    const region = regionOf(p, W, H);
    const angles = spokes.map(a => a.angle);
    return { ...p, x, z, urban, capital, region, angles, yaw: angles[0], random: rng(p.id) };
  }
  const places = options.provinces.map(city).sort((a, b) => +b.capital - +a.capital || +b.urban - +a.urban || a.id - b.id);
  for (const p of places) squares.add(footprint(p.x, p.z, p.urban ? 14 : 12, p.urban ? 14 : 12, p.yaw));
  return { W, H, inFringe, nx, nz, sx, sz, places, squares, lanes, land, wet, high, channel, cell, shores, riverbanks, nearest, normalX, dryFootprint };
}

/** Search the actual boundary in both directions. The fit checks keep the
 * apron and its supports on land with the front open to a navigable cove. */
export function landingSites(p, env) {
  const { sx, sz, nx, normalX, nearest, wet, high, land, shores } = env;
  const sites = [];
  for (const i of shores.get(p.id) ?? []) {
    const x = (i % nx + 0.5) * sx, z = (Math.floor(i / nx) + 0.5) * sz;
    if (!land(x, z, p.id)) continue;
    let dx = 0, dz = 0;
    for (let j = 0; j < 12; j++) {
      const a = TAU * j / 12;
      if (wet(x + Math.cos(a) * 7.7, z + Math.sin(a) * 7.7)) { dx += Math.cos(a); dz += Math.sin(a); }
    }
    if (Math.hypot(dx, dz) < 0.8) continue;
    const yaw = Math.atan2(-dx, dz);
    const dist = Math.hypot(nearest(x, p.x) - p.x, z - p.z);
    const height = high(x, z);
    let sealed = 0, clear = 0, inland = 0;
    for (let j = -2; j <= 2; j++) {
      const [a, b] = local(x, z, yaw, j * 3.42, -4.68);
      if (land(a, b, p.id) && high(a, b) < height + 1.82) sealed++;
      if (wet(...local(x, z, yaw, j * 3.42, 4.65))) clear++;
      if (land(...local(x, z, yaw, j * 3.42, -12.56), p.id)) inland++;
    }
    if (sealed < 1 || clear < 1 || !wet(...local(x, z, yaw, 0, 5.2))) continue;
    const deep = wet(...local(x, z, yaw, 0, 14.55));
    const score = dist + (10 - sealed - clear) * 13 + (5 - inland) * 3.75 + height * 8.6 + (deep ? 0 : 28);
    sites.push({ x: normalX(x), z, yaw, score, wide: sealed >= 4 && clear >= 4 && deep });
  }
  return sites.sort((a, b) => a.score - b.score);
}
