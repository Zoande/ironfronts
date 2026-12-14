import type { InstanceLayer } from './renderer-types';
import type { Mesh } from './scene-meshes';
import type { PropChunkRange, WorldManifest } from './types';
import { worldCopies } from './visibility';

export interface TerrainVisibility {
  instances: Uint32Array;
  draws: Array<{ firstInstance: number; instanceCount: number; lod: number }>;
}

export const SHORELINE_TERRAIN_LOD = 4;

export interface PropVisibility {
  instances: Uint32Array;
  draws: Array<{ mesh: Mesh; firstInstance: number; instanceCount: number; lod: number }>;
  visibleChunks: number;
}

export function buildTerrainVisibility(
  manifest: WorldManifest,
  cameraPosition: ArrayLike<number>,
  sampleHeight: (x: number, z: number) => number,
  intersectsView: (centerX: number, centerZ: number, radius: number) => boolean,
  lodScale = 1,
): TerrainVisibility {
  const chunksX = manifest.terrain.chunksX;
  const chunksY = manifest.terrain.chunksY;
  const chunksPerWorld = chunksX * chunksY;
  const chunkWidth = manifest.world.width / chunksX;
  const chunkHeight = manifest.world.height / chunksY;
  const chunkRadius = Math.hypot(chunkWidth, chunkHeight) * 0.72;
  const lodEntries: number[][] = [[], [], [], [], []];
  for (const copy of worldCopies(manifest.world.wrapX)) {
    const copyOffset = (copy - 1) * manifest.world.width;
    for (let chunkY = 0; chunkY < chunksY; chunkY += 1) {
      for (let chunkX = 0; chunkX < chunksX; chunkX += 1) {
        const centerX = (chunkX + 0.5) * chunkWidth + copyOffset;
        const centerZ = (chunkY + 0.5) * chunkHeight;
        const centerY = sampleHeight(centerX, centerZ);
        const distance = Math.hypot(
          centerX - cameraPosition[0], centerY - cameraPosition[1], centerZ - cameraPosition[2],
        );
        if (!intersectsView(centerX, centerZ, chunkRadius)) continue;
        const chunk = chunkY * chunksX + chunkX;
        const edgeDistance = Math.hypot(
          Math.max(0, Math.abs(cameraPosition[0] - centerX) - chunkWidth * 0.5),
          Math.max(0, Math.abs(cameraPosition[2] - centerZ) - chunkHeight * 0.5),
        );
        const detailedShore = manifest.terrain.shorelineChunks?.[chunk] === 1
          && edgeDistance < 245 * lodScale && distance < 820 * lodScale;
        const detailedGround = edgeDistance < 170 * lodScale && distance < 540 * lodScale;
        const lod = detailedShore || detailedGround ? SHORELINE_TERRAIN_LOD : distance < 1_050 * lodScale ? 0
          : distance < 2_350 * lodScale ? 1
          : distance < 5_000 * lodScale ? 2 : 3;
        lodEntries[lod].push(copy * chunksPerWorld + chunk);
      }
    }
  }
  const instances = new Uint32Array(lodEntries.reduce((sum, entries) => sum + entries.length, 0));
  const draws: TerrainVisibility['draws'] = [];
  let cursor = 0;
  for (let lod = 0; lod < lodEntries.length; lod += 1) {
    const entries = lodEntries[lod];
    if (!entries.length) continue;
    instances.set(entries, cursor);
    draws.push({ firstInstance: cursor, instanceCount: entries.length, lod });
    cursor += entries.length;
  }
  return { instances, draws };
}

export function buildPropVisibility(
  manifest: WorldManifest,
  ranges: PropChunkRange[],
  groupMeshes: (Mesh | (() => Mesh))[][],
  layerCount: number,
  cameraPosition: ArrayLike<number>,
  maximumDistance: number,
  lodDistances: [number, number],
  intersectsView: (centerX: number, centerZ: number, radius: number) => boolean,
  scenery?: InstanceLayer['scenery'],
  intersectsInstance?:(x:number,z:number,radius:number,height:number)=>boolean,
): PropVisibility {
  const chunksX = manifest.propChunks.chunksX;
  const chunksY = manifest.propChunks.chunksY;
  const chunkWidth = manifest.world.width / chunksX;
  const chunkHeight = manifest.world.height / chunksY;
  const chunkRadius = Math.hypot(chunkWidth, chunkHeight) * 0.55;
  const buckets = groupMeshes.map((meshes) => meshes.map(() => [] as number[]));
  const strategic = lodDistances[0] === Infinity;
  const { records, kind, hidden } = scenery ?? {};
  const max2 = maximumDistance * maximumDistance;
  const near2 = lodDistances[0] ** 2, mid2 = lodDistances[1] ** 2;
  const height = manifest.terrain.maxHeight ?? 0;
  let visibleChunks = 0;
  let total = 0;
  for (const copy of worldCopies(manifest.world.wrapX)) {
    const copyOffset = (copy - 1) * manifest.world.width;
    for (let chunkIndex = 0; chunkIndex < ranges.length; chunkIndex += 1) {
      const range = ranges[chunkIndex];
      if (!range?.instanceCount) continue;
      const centerX = (chunkIndex % chunksX + 0.5) * chunkWidth + copyOffset;
      const centerZ = (Math.floor(chunkIndex / chunksX) + 0.5) * chunkHeight;
      const distance = Math.hypot(
        centerX - cameraPosition[0], centerZ - cameraPosition[2], cameraPosition[1],
      );
      if (distance > maximumDistance + chunkRadius + height ||
          !intersectsView(centerX, centerZ, chunkRadius + 16)) continue;
      visibleChunks += 1;
      const lod = distance < lodDistances[0] ? 0 : distance < lodDistances[1] ? 1 : 2;
      const groups = groupMeshes.length === 1 ? [range] : range.groups;
      for (let group = 0; group < groups.length; group += 1) {
        const groupRange = groups[group];
        if (!groupRange?.instanceCount) continue;
        const meshGroup = Math.min(group, groupMeshes.length - 1);
        const meshLod = Math.min(lod, groupMeshes[meshGroup].length - 1);
        const bucket = buckets[meshGroup][meshLod];
        for (let index = 0; index < groupRange.instanceCount; index += 1) {
          const id = groupRange.firstInstance + index;
          if (hidden?.[id]) continue;
          if (!records || strategic) {
            bucket.push(copy * layerCount + id);
            total++;
            continue;
          }
          // A single chunk can span the whole screen. Classify each tree
          // or plot by its own position before selecting a mesh. The sun
          // now gets a separate view, including off-screen casters.
          const i = id * 8;
          const x = records[i] + copyOffset, z = records[i + 1];
          const dx = x - cameraPosition[0], dz = z - cameraPosition[2];
          const dy = Math.max(0, cameraPosition[1] - Math.min(20, height));
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > max2) continue;
          if (kind === 0) {
            const species = records[i + 3];
            if ((species === 12 || species === 15) && d2 > near2 * 1.65) continue;
            if ((species === 8 || species === 9 || species === 11) && d2 > mid2 * 1.65) continue;
            // Keep a stable subset at continent scale. Identity is independent
            // of draw count, viewport and which wrapped copy is visible.
            if (d2 > mid2 * 4 && ((Math.imul(id, 2654435761) >>> 0) / 4294967296) >
              Math.max(0.27, mid2 * 4 / d2)) continue;
          }
          if (intersectsInstance) {
            // Local height above terrain. Include foundations, wind and the
            // tallest silhouette for that category at this instance scale.
            const size = records[i+2];
            const radius = kind === 0 ? size*4.9+.38 : kind === 1 || kind === 5
              ? .6*Math.hypot(size,records[i+4])+1.3 : 3.5;
            const top = kind === 0 ? size*9.15*Math.max(.9,records[i+5])+.35 :
              kind === 1 || kind === 5 ? 4.3+2.35*records[i+3] : 6.4;
            if (!intersectsInstance(x,z,radius,top)) continue;
          } else if (!intersectsView(x,z,kind===0 ? 11 : kind===1 ? 18 : kind===5 ? 43 : 5)) continue;
          const level = Math.min(d2 < near2 ? 0 : d2 < mid2 ? 1 : 2, buckets[meshGroup].length - 1);
          buckets[meshGroup][level].push(copy * layerCount + id);
          total++;
        }
      }
    }
  }
  const instances = new Uint32Array(total);
  const draws: PropVisibility['draws'] = [];
  let cursor = 0;
  for (let group = 0; group < buckets.length; group += 1) {
    for (let lod = 0; lod < buckets[group].length; lod += 1) {
      const bucket = buckets[group][lod];
      if (!bucket.length) continue;
      instances.set(bucket, cursor);
      const model = groupMeshes[group][lod];
      const mesh = typeof model === 'function' ? model() : model;
      draws.push({ mesh, firstInstance: cursor, instanceCount: bucket.length, lod });
      cursor += bucket.length;
    }
  }
  return { instances, draws, visibleChunks };
}

/**
 * Hard visible-instance budget. When a frame's culled prop set still exceeds
 * `budget`, keep a stride-sampled subset within every draw (so each LOD /
 * mesh group is thinned proportionally and the spatial spread is preserved).
 * This is real submitted-instance reduction, not a shader-side fade.
 */
export function capVisibleInstances(visibility: PropVisibility, budget: number): PropVisibility {
  const total = visibility.instances.length;
  if (!Number.isFinite(budget) || total <= budget || total === 0) return visibility;

  const keepRatio = budget / total;
  const kept: number[] = [];
  const draws: PropVisibility['draws'] = [];
  for (const draw of visibility.draws) {
    const target = Math.max(1, Math.round(draw.instanceCount * keepRatio));
    const stride = draw.instanceCount / target;
    const firstInstance = kept.length;
    for (let step = 0; step < target; step += 1) {
      const local = Math.min(draw.instanceCount - 1, Math.floor(step * stride));
      kept.push(visibility.instances[draw.firstInstance + local]);
    }
    draws.push({
      mesh: draw.mesh,
      lod: draw.lod,
      firstInstance,
      instanceCount: kept.length - firstInstance,
    });
  }
  return { instances: Uint32Array.from(kept), draws, visibleChunks: visibility.visibleChunks };
}
