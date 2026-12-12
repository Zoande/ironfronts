import { FLORA, TOWN_MESHES } from '../../unit-art/scene/catalog';
import { createTerrainMesh, uploadIndexedMesh, uploadMesh } from './scene-meshes';
import { floraMesh } from './scenery/flora';
import type { Lod } from './scenery/kit';
import { roadsideMesh, townMesh } from './scenery/town';
import type { WorldManifest } from './types';
import type { WorldAssetBuffers } from './world-assets';

export function createSceneGeometry(device: GPUDevice, manifest: WorldManifest, buffers: WorldAssetBuffers) {
  const {
    roadVertexBuffer, roadIndexBuffer, hiddenConnectionVertexBuffer, hiddenConnectionIndexBuffer,
    waterwayVertexBuffer, waterwayIndexBuffer,
  } = buffers;
  const terrainMeshes = [65, 33, 17, 9, 129]
    .map((resolution) => createTerrainMesh(device, resolution, true));
  const polarCapMesh = createTerrainMesh(device, 65);
  // The finest coastal terrain grid uses the usual close-up water mesh.
  // Depth testing draws the waterline where the surfaces meet.
  const waterMeshes = [manifest.terrain.gridResolution, 33, 17, 9]
    .map((resolution) => createTerrainMesh(device, resolution));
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
  };
}
