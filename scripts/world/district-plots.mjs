import { REGIONS } from '../../unit-art/scene/catalog.ts';
import { FACILITY_ORDER, FACILITY_SIZE, SITE_STRIDE, footprint, siteOffset } from '../../unit-art/scene/plots.ts';
import { lots, local, landingSites, TAU, rng } from './district-land.mjs';

/** These lots are allocated before a player joins. Occupancy never changes
 * the location, even when knowledge of the province changes. Civilian uses
 * of an empty plot are culled against the occupied footprint at runtime. */
export function districtPlots(env, options) {
  const { W, nearest, normalX, places, lanes, squares, dryFootprint } = env;
  const occupied = lots(W, options.wrapX);
  const core = lots(W, options.wrapX);
  for (const p of places) core.add(footprint(p.x, p.z, 7.6, 7.6, p.yaw));
  const count = Math.max(...places.map(p => p.id)) + 1;
  const sites = new Float32Array(count * FACILITY_ORDER.length * SITE_STRIDE);
  const audit = { placed: 0, compact: 0, terraces: 0, missing: [], ports: 0, spill: 0, coastalNoBerth: [] };
  const save = (p, key, box, yaw, scale) => {
    occupied.add(box);
    sites.set([box.x, box.z, yaw, scale, REGIONS.indexOf(p.region) + rng(p.id * 514 + key.length)() * 0.98], siteOffset(p.id, key));
    audit.placed++;
    if (scale < 0.65) audit.compact++;
  };
  function port(p) {
    const [w, , d] = FACILITY_SIZE.shipyard;
    const berths = landingSites(p, env);
    for (const scale of [1, 0.76, 0.52, 0.35]) for (const berth of berths) {
      if (!berth.wide && scale > 0.76) continue;
      const { x, z, yaw } = berth;
      const box = footprint(x, z, w * scale, d * scale, yaw);
      if (!occupied.free(box, 0.5) || !lanes.free(box) || (scale > 0.52 && !squares.free(box))) continue;
      if (p.urban) save(p, 'shipyard', box, yaw, scale);
      p.port = { ...berth, scale };
      audit.ports++;
      return;
    }
    // Small islands and narrow rivers sometimes lack a full-width ledge.
    // Test the local direction of every available shore cell, down to a
    // short fitting slip. Low gates are kept outside the reserved through lane.
    const short = [];
    for (const i of env.shores.get(p.id) ?? []) {
      const px = (i % env.nx + 0.5) * env.sx, pz = (Math.floor(i / env.nx) + 0.5) * env.sz;
      for (let j = 0; j < 12; j++) {
        const yaw = j * TAU / 12;
        if (!env.wet(...local(px, pz, yaw, 0, 4))) continue;
        const [x, z] = local(px, pz, yaw, 0, 1.6);
        const box = footprint(x, z, w * 0.4, d * 0.4, yaw);
        if (!occupied.free(box) || !lanes.free(box)) continue;
        if (!env.land(...local(x, z, yaw, 0, -3))) continue;
        const score = Math.hypot(nearest(x, p.x) - p.x, z - p.z) + (env.wet(...local(x, z, yaw, 0, 11)) ? 0 : 17);
        short.push({ x, z, yaw, score, wide: false, scale: 0.4, box });
      }
    }
    if (short.length) {
      p.port = short.sort((a, b) => a.score - b.score)[0];
      if (p.urban) save(p, 'shipyard', p.port.box, p.port.yaw, p.port.scale);
      audit.ports++;
    } else if (p.urban) {
      // The presentation pass puts a river surface over the underlying
      // *game* water cells. A city with its only launch on one of those
      // cells needs a short river slip with a dry inboard approach.
      const river = [];
      for (const i of env.riverbanks.get(p.id) ?? []) {
        const px = (i % env.nx + 0.5) * env.sx, pz = (Math.floor(i / env.nx) + 0.5) * env.sz;
        for (let j = 0; j < 16; j++) {
          const yaw = j * TAU / 16;
          const [u, v] = local(px, pz, yaw, 0, env.sx * 1.15);
          const water = env.cell(u, v);
          if (water < 0 || options.provinceIds[water] || !env.channel(water)) continue;
          for (const scale of [0.71, 0.56, 0.39, 0.29]) {
            const [x, z] = local(u, v, yaw, 0, -d * scale * 0.47);
            const [gateX, gateZ] = local(x, z, yaw, 0, -d * scale * 0.48);
            const box = footprint(normalX(x), z, w * scale, d * scale, yaw);
            if (!env.land(gateX, gateZ) || !occupied.free(box) || !lanes.free(box)) continue;
            const score = Math.hypot(nearest(x, p.x) - p.x, z - p.z) + 7 * Math.abs(env.high(x, z) - env.high(gateX, gateZ))
              - scale * 23 + (squares.free(box) ? 0 : 14);
            river.push({ x: box.x, z, yaw, score, wide: false, river: true, scale, box });
            break;
          }
        }
      }
      // A playable launch can be across a narrow ribbon of neighbouring
      // land. Work from the water inward within the game's 18-unit reach.
      if (!river.length) {
        const reach = 18, limit = Math.ceil(82 / env.sx);
        for (let j = -limit; j <= limit; j++) for (let k = -limit; k <= limit; k++) {
          const wx = normalX(p.x + env.sx * k), wz = p.z + env.sz * j;
          const point = env.cell(wx, wz);
          if (point < 0 || options.provinceIds[point]) continue;
          for (let side = 0; side < 16; side++) {
            const yaw = side * TAU / 16;
            if (options.provinceIds[env.cell(...local(wx, wz, yaw, 0, -reach))] !== p.id + 1) continue;
            for (const scale of [0.61, 0.41, 0.32]) {
              const [x, z] = local(wx, wz, yaw, 0, -d * scale * 0.34);
              const box = footprint(normalX(x), z, w * scale, d * scale, yaw);
              if (!occupied.free(box) || !lanes.free(box)) continue;
              const [tx, tz] = local(x, z, yaw, 0, -d * scale * 0.49);
              if (!env.land(tx, tz) && !env.land(...local(tx, tz, yaw, 0, -1.5))) continue;
              const score = Math.hypot(nearest(x, p.x) - p.x, z - p.z) + 10 * Math.abs(env.high(x, z) - env.high(tx, tz))
                - scale * 21 + (squares.free(box) ? 0 : 15);
              river.push({ x: box.x, z, yaw, score, wide: false, river: true, scale, box });
              break;
            }
          }
        }
      }
      if (!river.length) { audit.coastalNoBerth.push(p.id); return; }
      p.port = river.sort((a, b) => a.score - b.score)[0];
      save(p, 'shipyard', p.port.box, p.port.yaw, p.port.scale);
      audit.ports++;
    }
  }

  function reserve(p, key, startRadius, sector) {
    const [w, , d] = FACILITY_SIZE[key];
    const long = w > 30;
    const random = rng(p.id * 127 + key.length);
    const yaw = p.angles[sector % p.angles.length];
    const turn = (sector % 2 ? Math.PI : 0) + yaw;
    const jitter = random() * 1.4;
    const trySite = (x, z, angle, scale, grade, strict) => {
      const area = footprint(normalX(x), z, w * scale, d * scale, angle);
      const inside = env.land(x, z, p.id);
      if (!inside && (strict || !env.inFringe(p, x, z, p.urban ? 37 : 29))) return false;
      if (!squares.free(area) || !lanes.free(area, 0.47) || !occupied.free(area, 0.71)) return false;
      if (!dryFootprint(area, inside ? p.id : undefined, grade, false)) return false;
      if (!inside) audit.spill++;
      save(p, key, area, angle, scale);
      return true;
    };
    for (const scale of [1, 0.82, 0.67, 0.53, 0.4, 0.28]) {
      const grade = (long ? 1.51 : 1.09) / scale;
      // Try both sides of each real route with the entrance facing it.
      for (let a = 0; a < Math.min(7, p.angles.length); a++) {
        const axis = p.angles[(a + sector) % p.angles.length];
        for (const sign of (sector % 2 ? [-1, 1] : [1, -1])) {
          const angle = axis + (sign > 0 ? Math.PI : 0);
          for (let i = 0; i < 4; i++) {
            const offset = (startRadius + jitter + i * 10) * Math.max(0.53, scale);
            const [x, z] = local(p.x, p.z, axis, offset, sign * (5.14 + d * scale * 0.5));
            if (trySite(x, z, angle, scale, grade, scale > 0.83)) return;
          }
        }
      }
      // Then infill blocks between spokes, preferring the closer pieces.
      for (let i = 0; i < 76; i++) {
        const a = i * 2.39996323 + turn + jitter;
        const r = (0.44 + (i % 19) * 0.071) * startRadius * Math.max(0.76, scale) + 7;
        const x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        const angle = i % 3 === 0 ? turn + Math.PI * 0.5 : i % 3 === 1 ? turn : a + TAU / 4;
        if (trySite(x, z, angle, scale, grade, scale > 0.83)) return;
      }
    }
    // Search the original ID raster directly on narrow islands. In the
    // smallest villages keep a central muster point and the through route
    // clear. Allow a masonry terrace on the coastal slope as a last resort.
    const extended = p.urban ? 46 : 36;
    const spacing = Math.max(1.37, env.sx * 0.62);
    const candidates = [];
    for (let j = -extended; j < extended; j += spacing) {
      for (let i = -extended; i < extended; i += spacing) {
        const x = normalX(p.x + i), z = p.z + j;
        if (!env.land(x, z) || !env.inFringe(p, x, z, extended)) continue;
        const radius = Math.hypot(i, j);
        candidates.push({ x, z, score: Math.abs(radius - 14) + (env.land(x, z, p.id) ? 0 : 13) });
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    for (const scale of [0.41, 0.32, 0.24, 0.19, 0.15]) {
      for (const { x, z } of candidates) {
        for (const a of [yaw, yaw + Math.PI / 2, 0, Math.PI / 2]) {
          const box = footprint(x, z, w * scale, d * scale, a);
          if (!core.free(box) || !lanes.free(box) || !occupied.free(box, 0.19)) continue;
          if (!dryFootprint(box, undefined, 2.71, false) && scale > 0.24) continue;
          save(p, key, box, a, scale);
          audit.terraces++;
          return;
        }
      }
    }
    if (p.coastal) {
      for (const i of env.shores.get(p.id) ?? []) {
        const x = (i % env.nx + 0.5) * env.sx, z = (Math.floor(i / env.nx) + 0.5) * env.sz;
        if (!env.land(x, z)) continue;
        for (const scale of [0.31, 0.22, 0.16]) for (let j = 0; j < 12; j++) {
          const a = j * TAU / 12;
          const [px, pz] = local(x, z, a, 0, -d * scale * 0.43);
          const box = footprint(normalX(px), pz, w * scale, d * scale, a);
          if (!core.free(box) || !lanes.free(box) || !occupied.free(box, 0.15)) continue;
          save(p, key, box, a, scale);
          audit.terraces++;
          return;
        }
      }
    }
    // Small ocean islands sometimes have a single land cell between the
    // settlement and the tide. Build out a compact retaining wall, with
    // the inboard edge tied to dry ground. It never writes to the sea mask.
    for (const scale of [0.26, 0.21, 0.165, 0.13]) {
      for (let ring = 0; ring < (p.coastal ? 9 : 26); ring++) {
        const radius = 4.65 + ring * (p.coastal ? 1.16 : 1.83);
        for (let j = 0; j < 56; j++) {
          const a = yaw + TAU * j / 56;
          const [px, pz] = local(p.x, p.z, a, 0, -radius);
          if (!env.land(px, pz) && (!p.coastal || !env.land(...local(px, pz, a, 0, d * scale * 0.55 + 1.55), p.id))) continue;
          const box = footprint(normalX(px), pz, w * scale, d * scale, a);
          if (!core.free(box) || !lanes.free(box) || !occupied.free(box, 0.06)) continue;
          save(p, key, box, a, scale);
          audit.terraces++;
          return;
        }
      }
    }
    // A few islets occupy just one or two dry texels. Give them a row
    // of raised plots around the muster point. Their piers use the same
    // datum as the quay and leave the actual crossing corridor clear.
    if (p.coastal) {
      for (const scale of [0.23, 0.18]) for (const r of [6.8, 8.6, 11]) {
        for (let j = 0; j < 32; j++) {
          const a = yaw + j * TAU / 32;
          const [px, pz] = local(p.x, p.z, a, 0, -r);
          const box = footprint(normalX(px), pz, w * scale, d * scale, a);
          if (!core.free(box) || !lanes.free(box) || !occupied.free(box, 0.06)) continue;
          save(p, key, box, a, scale);
          audit.terraces++;
          return;
        }
      }
    }
    audit.missing.push([p.id, key]);
  }

  for (const p of places) if (p.coastal && (p.urban || p.capital || rng(p.id * 77)() < 0.18)) port(p);
  for (const p of places) {
    reserve(p, p.urban ? 'aircraftFactory' : 'airbase', p.urban ? 46 : 34, 1);
    reserve(p, 'recruitmentOffice', 18, 0);
    reserve(p, 'barracks', 29, 1);
    reserve(p, 'fort', 37, 2);
    reserve(p, 'ordnance', 33, 3);
    if (p.urban) {
      reserve(p, 'industry', 35, 4);
      reserve(p, 'tankPlant', 44, 5);
      reserve(p, 'missileSite', 46, 6);
    }
  }
  return { sites, audit };
}
