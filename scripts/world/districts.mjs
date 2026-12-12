import { DISTRICT_KITS, REGIONS, STRUCTURES, STRUCTURE_ID, SMALL_DRESSING } from '../../unit-art/scene/catalog.ts';
import { footprint } from '../../unit-art/scene/plots.ts';
import { districtLand, lots, local, TAU } from './district-land.mjs';
import { districtPlots } from './district-plots.mjs';
import { vegetation } from './vegetation.mjs';

const landmarks = {
  industrial: ['clockTower', 'chapel', 'mill', 'waterTower'],
  mediterranean: ['clockTower', 'arcade', 'chapel', 'villa'],
  northern: ['chapel', 'granary', 'clockTower', 'mill'],
  arid: ['bathhouse', 'courtyard', 'bazaar', 'arcade'],
  tropical: ['clockTower', 'veranda', 'bazaar', 'mill'],
  eastAsian: ['pagoda', 'shophouse', 'bazaar', 'arcade'],
};

function townscape(env, options) {
  const { W, lanes, squares, normalX, inFringe, dryFootprint, land } = env;
  const buildings = [], lamps = [], barriers = [], signs = [];
  const blocks = lots(W, options.wrapX), rejected = new Set(), showcases = {};
  const planters = [], neighborhoods = [];
  let failed = 0, bestCove = 0, bestCity = 0;
  let minCenter = Infinity;
  const byType = {}, byStyle = {}, byProvince = {};

  function build(p, name, x, z, yaw, scale, atDock = false, compact = false) {
    const [dw, dh, dd] = STRUCTURES[name];
    const w = dw * scale, d = dd * scale;
    const site = footprint(normalX(x), z, w, d, yaw);
    if (!blocks.free(site, 0.13) || !lanes.free(site, 0.24)) return false;
    if (!atDock) {
      if (!compact && !squares.free(site, 0.09)) return false;
      if (!inFringe(p, x, z, p.capital ? 49 : p.urban ? 39 : 27) &&
          !(p.port && Math.hypot(env.nearest(x, p.port.x) - p.port.x, z - p.port.z) < 24)) return false;
      if (!dryFootprint(site, undefined, compact ? 1.14 : (SMALL_DRESSING.has(name) ? 0.48 : 0.92) * scale)) {
        if (!land(x, z)) { failed++; rejected.add(p.id); }
        return false;
      }
    }
    const variation = p.random();
    const h = dh * scale * (atDock || SMALL_DRESSING.has(name) ? 1 : 0.916 + 0.17 * p.random());
    const style = REGIONS.indexOf(p.region) + 0.001 + variation * 0.992;
    buildings.push(site.x, site.z, w, h, d, yaw, style, STRUCTURE_ID[name]);
    blocks.add(site);
    byType[name] = (byType[name] ?? 0) + 1;
    byStyle[p.region] = (byStyle[p.region] ?? 0) + 1;
    if (!SMALL_DRESSING.has(name)) byProvince[p.id] = (byProvince[p.id] ?? 0) + 1;
    minCenter = Math.min(minCenter, Math.hypot(env.nearest(x, p.x) - p.x, z - p.z));
    return true;
  }

  function fixture(p, layer, x, z, yaw, scale) {
    const width = layer === barriers ? 2.61 : layer === signs ? 1.94 : 0.48;
    const box = footprint(normalX(x), z, width * scale, 0.49 * scale, yaw);
    if (!squares.free(box) || !lanes.free(box) || !blocks.free(box, 0.19) || !dryFootprint(box, undefined, 0.36)) return;
    blocks.add(box);
    layer.push(box.x, z, scale, scale, scale, yaw, p.random(), 0);
  }

  function docks(p) {
    const { x, z, yaw, scale, wide } = p.port;
    const main = (wide && scale >= 0.7 && p.urban) || (p.capital && scale > 0.5);
    const name = main ? 'quay' : 'wharf';
    const size = main ? 0.88 * Math.min(1, scale * 1.28) : Math.min(0.94, scale);
    if (!build(p, name, x, z, yaw, size, true)) return;
    const w = STRUCTURES[name][0] * size, d = STRUCTURES[name][2] * size;
    let count = 0;
    for (const sign of [-1, 1]) {
      const [lx, lz] = local(x, z, yaw, sign * (w * 0.5 + 4.18), -d * 0.47);
      if (main && !p.beacon && build(p, 'lighthouse', lx, lz, yaw, 0.76)) { p.beacon = true; count++; }
      for (let j = 0; j < 5; j++) {
        const [tx, tz] = local(x, z, yaw, sign * (w * 0.5 + 1.38 + j * 2.46), -d * 0.77);
        planters.push([p, tx, tz, 0.68 + p.random() * 0.26]);
      }
    }
    for (let j = 0; j < (main ? 3 : 1); j++) {
      for (let k = -2; k <= 2; k++) {
        const key = !j && !k ? 'warehouse' : !j && k === 1 ? 'depot' :
          DISTRICT_KITS[p.region][Math.floor(p.random() * 6)];
        const [tx, tz] = local(x, z, yaw, k * 7.07 + (j % 2) * 2.31, -d * 0.5 - 4.34 - 6.24 * j);
        if (build(p, key, tx, tz, yaw, 0.75 + p.random() * 0.13)) count++;
      }
    }
    for (let j = -2; j <= 2; j++) {
      const [tx, tz] = local(x, z, yaw, 2.1 * j, -d * 0.5 - 1.35);
      if (j === 0) continue;
      build(p, j % 2 ? 'stores' : 'cart', tx, tz, yaw + 0.19 * j, 0.62);
    }
    if (main) {
      const score = count + size * 4 + (p.beacon ? 3 : 0) + (p.region === 'mediterranean' ? 8 : 0)
        + (p.capital ? 2 : 0) - 0.057 * Math.hypot(env.nearest(x, p.x) - p.x, z - p.z);
      if (score > bestCove) {
        bestCove = score;
        showcases.harbour = [x, z];
      }
    }
  }

  function fronts(p) {
    const { x, z, capital, urban, region, angles, random } = p;
    const kit = DISTRICT_KITS[region], crowded = urban || capital;
    const theme = landmarks[region];
    const village = region === 'arid' ? 'bazaar' : region === 'tropical' || region === 'eastAsian'
      ? kit[0] : p.terrainId === 10 && random() < 0.55 ? 'farm' : kit[1];
    const target = crowded ? Math.floor((capital ? 78 : 43) + Math.min(20, p.population / 17800))
      : Math.floor(2.6 + Math.min(7.5, p.population / 18900) + 3.2 * random());
    const start = byProvince[p.id] ?? 0;
    const remaining = () => (byProvince[p.id] ?? 0) - start;
    const busy = capital || p.population >= 260000;
    const extent = capital ? 45 : urban ? 36 : 24;
    const axes = angles.slice();
    if (axes.length === 1) axes.push(axes[0] + Math.PI);
    const kitScale = crowded ? 0.79 : 0.85;
    let landmark = false, square = false, mill = false;
    const flags = [];
    // The frontage is set back from the swept lane. A second row sits
    // behind a narrow alley and shares the first row's axis.
    for (let row = 0; row < (crowded ? 3 : 1); row++) {
      for (let a = 0; a < axes.length; a++) {
        const axis = axes[a];
        for (const sign of [-1, 1]) {
          const yaw = axis + (sign > 0 ? Math.PI : 0);
          let offset = (row ? 0.74 : 7.81) + random() * 1.11;
          while (offset < extent && remaining() < target) {
            let name;
            const n = remaining();
            if (!landmark) name = crowded ? theme[0] : village;
            else if (!square && crowded && (n >= 2 || row > 0)) name = 'square';
            else if (!mill && n >= 6 && crowded && region !== 'arid') name = 'mill';
            else if (crowded && (n === 9 || n === 17 || (busy && n === 23))) name = theme[(n % 3) + 1];
            else if (!crowded && random() < 0.21) name = random() < 0.42 && !mill ? 'windmill' : 'cottage';
            else name = kit[Math.floor(random() * (crowded ? 8 : 6))];
            const [w, , d] = STRUCTURES[name];
            const size = kitScale * (0.89 + random() * 0.21);
            const reach = 4.68 + d * size / 2 + row * 7.41 + random() * 0.21;
            const center = offset + w * size / 2;
            const [tx, tz] = local(x, z, axis, center, sign * reach);
            if (build(p, name, tx, tz, yaw + (random() - 0.5) * 0.041, size)) {
              if (name === 'square') square = true;
              else {
                landmark = true;
                mill ||= name === 'mill' || name === 'windmill';
              }
              if (row === 0) flags.push([axis, sign, offset, w * size]);
              offset += w * size + (crowded ? 0.33 : 0.93) + random() * (crowded ? 0.8 : 2.89);
            } else offset += 2.83;
          }
        }
      }
    }
    // A clipped coast or a radial junction can leave useful wedge-shaped
    // lots between blocks. Fill those with finer-grained local architecture.
    for (let i = 0; i < (crowded ? 206 : 46) && remaining() < target; i++) {
      const direction = TAU * random(), r = 9 + random() * (extent - 8);
      const tx = x + Math.cos(direction) * r, tz = z + Math.sin(direction) * r;
      const slot = !landmark ? (crowded ? theme[0] : village) : i % 4 === 3 ? 'cabin' : kit[i % 6];
      if (build(p, slot, tx, tz, direction + TAU / 4, 0.53 + random() * 0.21)) landmark = true;
    }
    for (const [a, sign, offset, span] of flags) {
      const yaw = a + (sign > 0 ? Math.PI : 0);
      if (random() < 0.52) {
        const [u, v] = local(x, z, a, offset, sign * 4.14);
        if (crowded) fixture(p, lamps, u, v, yaw, 0.84 + random() * 0.15);
        else if (offset > 9) fixture(p, signs, u, v, yaw, 0.92);
      }
      if (random() < (crowded ? 0.56 : 0.75)) {
        const [u, v] = local(x, z, a, offset + span + 0.27, sign * 5.38);
        planters.push([p, u, v, 0.69 + random() * 0.27]);
      }
      const [u, v] = local(x, z, a, offset + span * 0.43, sign * 10.96);
      if (!crowded && random() < 0.56) fixture(p, barriers, u, v, yaw, 1.38);
      if (random() < 0.41) build(p, random() < 0.63 ? 'garden' : 'cart', u, v, yaw + random() * 0.42, 0.66);
    }
    // Fill difficult corners last. A mountain stop may only have a
    // terrace big enough for a lodge. Never squeeze one into a road.
    if (!(byProvince[p.id] > 0)) {
      const micro = [crowded ? theme[0] : 'logHouse', 'cabin', 'cabin', crowded ? kit[0] : 'cabin'];
      for (let i = 0; i < 416 && (byProvince[p.id] ?? 0) < (crowded ? 6 : 1); i++) {
        const a = i * 2.39996323;
        const r = 7.7 + (i % 31) * (crowded ? 0.94 : 0.52);
        const [u, v] = local(x, z, a, 0, -r);
        const name = micro[i % micro.length];
        const w = 0.44 + (i % 7) * 0.037;
        build(p, name, u, v, a, w, false, true);
      }
    }
    // On the smallest islands the central square can take up almost all
    // of the usable ground. A pile-supported fishing shed faces the water.
    if (!byProvince[p.id] && p.coastal) {
      outer: for (const size of [0.61, 0.46, 0.34]) {
        for (const k of env.shores.get(p.id) ?? []) {
          const u = (k % env.nx + 0.5) * env.sx, v = (Math.floor(k / env.nx) + 0.5) * env.sz;
          for (let j = 0; j < 16; j++) {
            const yaw = TAU * j / 16;
            if (!env.wet(...local(u, v, yaw, 0, 3.91))) continue;
            const [px, pz] = local(u, v, yaw, 0, 1.23);
            if (Math.hypot(env.nearest(px, x) - x, pz - z) < 3.2) continue;
            if (build(p, 'wharf', px, pz, yaw, size, true)) break outer;
          }
        }
      }
    }
    const count = byProvince[p.id] ?? 0;
    for (let i = 0; i < Math.min(46, count * 2); i++) {
      const a = i * 2.3999, r = 9 + random() * (extent - 6);
      const [u, v] = local(x, z, a, r, 0);
      if (i % 3) planters.push([p, u, v, 0.65 + random() * 0.39]);
      else build(p, ['cart', 'stores', 'garden', 'bazaar'][i % 4], u, v, a, 0.66);
    }
    const score = count + (capital ? 12 : 0) + (p.region === 'mediterranean' ? 8 : 0);
    if (score > bestCity) { bestCity = score; showcases.downtown = [x, z]; }
    neighborhoods.push([p, count]);
  }
  for (const p of env.places) if (p.port) docks(p);
  for (const p of env.places) fronts(p);
  return { buildings: new Float32Array(buildings), lamps: new Float32Array(lamps),
    barriers: new Float32Array(barriers), signs: new Float32Array(signs), blocks, planters, neighborhoods, showcases,
    audit: { byType, byStyle, minCenter, rejectedCoastalFootprints: failed, coastalProvincesAffected: rejected.size,
      settlements: Object.keys(byProvince).length, empty: env.places.filter(p => !byProvince[p.id]).map(p => p.id) } };
}

/** Surface B remains the ocean depth over water. On land its signed distance
 * from 128 now holds the amount of cobblestone or canopy. Both are sampled
 * with the same map transform in the atlas and the close view. */
export function groundUse(options, buildings, trees) {
  const { surface, width, height, worldWidth: W, worldHeight: H, wrapX } = options;
  const scale = width / W;
  for (let i = 0; i < surface.length; i += 4) if (surface[i + 3]) surface[i + 2] = 128;
  function paint(x, z, radius, value) {
    const u = x * scale - 0.5, v = z * height / H - 0.5;
    const r = Math.max(1.47, radius * scale);
    for (let y = Math.max(0, Math.ceil(v - r)); y <= Math.min(height - 1, Math.floor(v + r)); y++) {
      for (let i = Math.ceil(u - r); i <= Math.floor(u + r); i++) {
        if (!wrapX && (i < 0 || i >= width)) continue;
        const k = (y * width + (i + width) % width) * 4;
        if (!surface[k + 3]) continue;
        const strength = 1 - ((i - u) ** 2 + (y - v) ** 2) / (r * r);
        if (strength <= 0) continue;
        const intensity = Math.round(Math.min(1, strength * 1.31) * value);
        if (value > 0) surface[k + 2] = Math.max(surface[k + 2], 128 + intensity);
        else if (surface[k + 2] <= 128) surface[k + 2] = Math.min(surface[k + 2], 128 + intensity);
      }
    }
  }
  for (let i = 0; i < trees.length; i += 8) {
    const id = trees[i + 3];
    if (id !== 8 && id !== 9 && id !== 11 && id !== 12 && id !== 15) {
      paint(trees[i], trees[i + 1], 6.4 * trees[i + 2], -Math.round(76 + 28 * trees[i + 7]));
    }
  }
  for (let i = 0; i < buildings.length; i += 8) {
    const id = buildings[i + 7];
    if (id === STRUCTURE_ID.cart || id === STRUCTURE_ID.windmill || id === STRUCTURE_ID.garden) continue;
    const radius = Math.max(buildings[i + 2], buildings[i + 4]) * 0.68 + 4.9;
    paint(buildings[i], buildings[i + 1], radius, id === STRUCTURE_ID.farm ? 69 : 127);
  }
}

export function districts(options) {
  const env = districtLand(options);
  const lots = districtPlots(env, options);
  const towns = townscape(env, options);
  const { trees, tally, forest } = vegetation(env, towns, options);
  const { buildings, lamps, barriers, signs } = towns;
  groundUse(options, buildings, trees);
  return { trees, buildings, lamps, barriers, signs, sites: lots.sites,
    showcases: { ...towns.showcases, ...(forest ? { woodland: forest } : {}) },
    audit: { ...towns.audit, vegetation: tally, districts: lots.audit } };
}
