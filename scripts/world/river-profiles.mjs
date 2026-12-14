import { sampleHeight } from '../infrastructure/common.mjs';
import { clamp, smoothstep, wrap } from './raster.mjs';

export const SEA_LEVEL = 0.35;
const MAXIMUM_RIVER_GRADE = 0.16;
const UPLAND_PROFILE_DEPTH = 1.65;
const CARDINALS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const NEIGHBORS = [...CARDINALS, [-1, -1], [1, -1], [-1, 1], [1, 1]];

class LevelQueue {
  entries = [];

  push(index, level) {
    const entries = this.entries;
    let slot = entries.length;
    entries.push(null);
    while (slot > 0) {
      const parent = (slot - 1) >> 1;
      if (entries[parent].level <= level) break;
      entries[slot] = entries[parent];
      slot = parent;
    }
    entries[slot] = { index, level };
  }

  pop() {
    const entries = this.entries;
    const first = entries[0];
    const last = entries.pop();
    if (!entries.length) return first;
    let slot = 0;
    while (slot * 2 + 1 < entries.length) {
      let child = slot * 2 + 1;
      if (child + 1 < entries.length && entries[child + 1].level < entries[child].level) child += 1;
      if (last.level <= entries[child].level) break;
      entries[slot] = entries[child];
      slot = child;
    }
    entries[slot] = last;
    return first;
  }
}

export function solveRiverProfiles({
  provinceIds, movementMask, visualMask, heights, heightWidth, heightHeight,
  width, height, worldWidth, worldHeight, wrapX,
}) {
  const stepX = worldWidth / width;
  const stepZ = worldHeight / height;
  const slots = new Map();
  const samples = [];
  const indexAt = (x, y) => y < 0 || y >= height || (!wrapX && (x < 0 || x >= width))
    ? -1 : y * width + wrap(x, width);
  const open = (index) => provinceIds[index] === 0 && movementMask[index] < 128 && visualMask[index] < 128;
  const isOutlet = (x, y) => {
    for (const [dx, dy] of CARDINALS) {
      // Require a strip opening into a wider body. Small gaps in the mask
      // between two narrow reaches must not pin a mountain river to sea level.
      if (open(indexAt(x + dx, y + dy))
        && open(indexAt(x + dx * 2, y + dy * 2))
        && open(indexAt(x + dx * 2 - dy, y + dy * 2 + dx))
        && open(indexAt(x + dx * 2 + dy, y + dy * 2 - dx))) return true;
    }
    return false;
  };
  const queue = new LevelQueue();
  for (let index = 0; index < provinceIds.length; index += 1) {
    if (movementMask[index] < 128 && visualMask[index] < 128) continue;
    const x = index % width;
    const y = Math.floor(index / width);
    const worldX = (x + 0.5) * stepX;
    const worldZ = (y + 0.5) * stepZ;
    const terrain = sampleHeight(heights, heightWidth, heightHeight, worldWidth, worldHeight, worldX, worldZ);
    // At altitude, an opening in the river mask may be an inland basin.
    // Preserve the local relief through steep terrain and keep the original
    // grade-limited transition near the receiving level.
    const upland = smoothstep(3, 8, terrain);
    const minimumLevel = SEA_LEVEL + Math.max(0, terrain - UPLAND_PROFILE_DEPTH - SEA_LEVEL) * upland;
    const outlet = minimumLevel === SEA_LEVEL && isOutlet(x, y);
    const level = outlet ? SEA_LEVEL : Math.max(SEA_LEVEL, terrain - 0.6);
    slots.set(index, samples.length);
    queue.push(samples.length, level);
    samples.push({ x, y, worldX, worldZ, level, ceiling: level, minimumLevel, outlet, neighbors: [] });
  }
  for (const sample of samples) {
    for (const [dx, dy] of NEIGHBORS) {
      const index = slots.get(indexAt(sample.x + dx, sample.y + dy));
      if (index !== undefined) sample.neighbors.push({ index, limit: MAXIMUM_RIVER_GRADE * Math.hypot(dx * stepX, dy * stepZ) });
    }
  }

  // Spread the grade limits uphill from outlets and low terrain. Starting
  // from every sample gives the highest profile within the terrain bounds.
  function grade() {
    while (queue.entries.length) {
      const { index, level } = queue.pop();
      if (level !== samples[index].level) continue;
      for (const neighbor of samples[index].neighbors) {
        const next = samples[neighbor.index];
        const limit = level + neighbor.limit;
        if (next.level <= limit) continue;
        next.level = limit;
        queue.push(neighbor.index, limit);
      }
    }
  }
  grade();

  const visited = new Uint8Array(samples.length);
  const outlets = samples.filter((sample) => sample.outlet).length;
  function seed(index) {
    visited[index] = 1;
    queue.push(index, samples[index].level);
  }
  function drain() {
    while (queue.entries.length) {
      const { index, level } = queue.pop();
      for (const neighbor of samples[index].neighbors) {
        if (visited[neighbor.index]) continue;
        const next = samples[neighbor.index];
        next.level = Math.max(level, next.level);
        seed(neighbor.index);
      }
    }
  }
  for (let index = 0; index < samples.length; index += 1) if (samples[index].outlet) seed(index);
  drain();
  // Inland components with no mapped outlet drain toward their lowest point.
  const inland = samples.map((_, index) => index).filter((index) => !visited[index]);
  inland.sort((a, b) => samples[a].level - samples[b].level);
  let closedComponents = 0;
  for (const index of inland) {
    if (visited[index]) continue;
    closedComponents += 1;
    seed(index);
    drain();
  }
  // Some movement rivers run across a watershed into a second basin.
  // Flooding solely from the outlet raises the entire basin to the pass
  // elevation, leaving a floating ribbon above the towns. Allow a local
  // low point here, then propagate the grade limit through its neighbours.
  let bankLimited = 0;
  for (const [index, sample] of samples.entries()) {
    if (sample.level <= sample.ceiling) continue;
    sample.level = sample.ceiling;
    queue.push(index, sample.level);
    bankLimited += 1;
  }
  grade();
  let maximumDrainageGrade = 0;
  let maximumGrade = 0;
  let reliefFollowingSamples = 0;
  for (const sample of samples) {
    if (sample.minimumLevel > sample.level) reliefFollowingSamples += 1;
    for (const neighbor of sample.neighbors) {
      const other = samples[neighbor.index];
      const drainageRise = Math.abs(sample.level - other.level);
      const rise = Math.abs(Math.max(sample.level, sample.minimumLevel) - Math.max(other.level, other.minimumLevel));
      const distance = neighbor.limit / MAXIMUM_RIVER_GRADE;
      maximumDrainageGrade = Math.max(maximumDrainageGrade, drainageRise / distance);
      maximumGrade = Math.max(maximumGrade, rise / distance);
    }
  }
  for (const sample of samples) sample.level = Math.max(sample.level, sample.minimumLevel);

  // Extend the solved heights by two mask texels to support the interpolated
  // banks and ribbon vertices. Both mesh builders sample this same surface.
  const levels = new Float32Array(provinceIds.length);
  const distances = new Uint8Array(provinceIds.length).fill(255);
  for (const sample of samples) {
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const index = indexAt(sample.x + dx, sample.y + dy);
        const distance = dx * dx + dy * dy;
        if (index < 0 || distance >= distances[index]) continue;
        distances[index] = distance;
        levels[index] = sample.level;
      }
    }
  }
  const levelAt = (x, z) => sampleHeight(
    levels, width, height, worldWidth, worldHeight,
    wrapX ? x : clamp(x, stepX * 0.5, worldWidth - stepX * 0.5), z,
  );
  // The unassigned portion of the extended field uses the receiving level.
  for (let index = 0; index < levels.length; index += 1) if (!levels[index]) levels[index] = SEA_LEVEL;
  return {
    samples,
    levelAt,
    report: {
      samples: samples.length, outlets, closedComponents, bankLimited, maximumGrade, maximumDrainageGrade,
      gradeLimit: MAXIMUM_RIVER_GRADE, reliefFollowingSamples, seaLevel: SEA_LEVEL,
    },
  };
}
