import { subdivisions } from '../shaders/tile-grid';
import { FLORA, TOWN_MESHES } from '../../unit-art/scene/catalog';
import { createTerrainMesh, type Mesh, uploadIndexedMesh, uploadMesh } from './scene-meshes';
import { facilityMesh, type FacilityDesign } from './scenery/facilities';
import { floraMesh } from './scenery/flora';
import type { Lod } from './scenery/kit';
import { roadsideMesh, townMesh } from './scenery/town';
import type { WorldManifest } from './types';
import type { WorldAssetBuffers } from './world-assets';

/**
 * Dense districts use only a few of the designs. Tallies change with recon
 * and construction. Upload a mesh only when a nonempty visibility bucket
 * first needs its level of detail, and retire superseded stages promptly.
 */
function createFacilityLibrary(device: GPUDevice) {
  const active = new Map<string, Array<Mesh | undefined>>();
  return (designs: readonly FacilityDesign[]) => {
    const live = new Set<string>();
    const groups = designs.map(design => {
      const key = [design.type, design.tier, design.stage].join('-');
      live.add(key);
      const meshes = active.get(key) ?? [];
      active.set(key, meshes);
      return ([0, 1, 2] as const).map(lod => () => {
        const current = meshes[lod];
        if (current) return current;
        const { vertices, indices } = facilityMesh(design, lod);
        return (meshes[lod] = uploadMesh(device, key + ' L' + lod, vertices, indices));
      });
    });
    for (const [key, meshes] of active) {
      if (live.has(key)) continue;
      active.delete(key);
      for (const mesh of meshes) {
        mesh?.vertex.destroy();
        mesh?.index.destroy();
      }
    }
    return groups;
  };
}

export function createSceneGeometry(device: GPUDevice, manifest: WorldManifest, buffers: WorldAssetBuffers) {
  const {
    roadVertexBuffer, roadIndexBuffer, hiddenConnectionVertexBuffer, hiddenConnectionIndexBuffer,
    waterwayVertexBuffer, waterwayIndexBuffer,
  } = buffers;
  const grid = manifest.terrain.gridResolution;
  const tileSize = (resolution: number, lod: number) => 1+(resolution-1)/subdivisions(lod,grid);
  const terrainMeshes = [65, 33, 17, 9, 129]
    .map((resolution, lod) => createTerrainMesh(device, tileSize(resolution,lod), true));
  const polarCapMesh = createTerrainMesh(device, 65);
  // The finest coastal terrain grid uses the usual close-up water mesh.
  // Depth testing draws the waterline where the surfaces meet.
  const waterMeshes = [grid, 33, 17, 9, grid]
    .map((resolution, lod) => createTerrainMesh(device, tileSize(resolution,lod)));
  const roadMesh = uploadIndexedMesh(device, 'terrain roads', roadVertexBuffer, roadIndexBuffer, manifest.buffers.roadIndices.count);
  const hiddenConnectionMesh = uploadIndexedMesh(device, 'floating hidden connections', hiddenConnectionVertexBuffer,
    hiddenConnectionIndexBuffer, manifest.buffers.hiddenConnectionIndices.count);
  const waterwayMesh = uploadIndexedMesh(device, 'supplied rivers and canals', waterwayVertexBuffer,
    waterwayIndexBuffer, manifest.buffers.waterwayIndices.count);
  const group = (name: string, draw: (lod: Lod) => ReturnType<typeof townMesh>) =>
    ([0, 1, 2] as const).map((lod) => {
      const { vertices, indices } = draw(lod);
      return uploadMesh(device, name + ' L' + lod, vertices, indices);
    });

  // Old root packages encode just two canopy bins and eight town bins.
  const flora = manifest.terrain.sceneryVersion ? FLORA : ['oak', 'fir'] as const;
  const towns = manifest.terrain.sceneryVersion ? TOWN_MESHES
    : ['cottage', 'townhouse', 'shop', 'mill', 'clockTower', 'farm', 'villa', 'warehouse'] as const;
  const treeMeshes = flora.map(name => group(name, lod => floraMesh(name, lod)));
  const buildingMeshes = towns.map(name => group(name, lod => townMesh(name, lod)));
  const lampMeshes = group('road lamp', lod => roadsideMesh('lamp', lod));
  const barrierMeshes = group('fence', lod => roadsideMesh('barrier', lod));
  const signMeshes = group('sign', lod => roadsideMesh('sign', lod));
  return {
    terrainMeshes, polarCapMesh, waterMeshes, roadMesh, hiddenConnectionMesh, waterwayMesh,
    treeMeshes, buildingMeshes, lampMeshes, barrierMeshes, signMeshes,
    facilities: createFacilityLibrary(device),
  };
}
