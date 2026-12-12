import {
  createBarrierMesh, createBuildingArchetypeMesh, createLampMesh, createSignMesh, createTerrainMesh,
  createTreeFamilyMesh, uploadIndexedMesh,
} from './scene-meshes';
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
  const treeMeshes = (['broadleaf', 'conifer'] as const).map((family) =>
    [0, 1, 2].map((lod) => createTreeFamilyMesh(device, family, lod as 0 | 1 | 2)));
  // Must match the archetype bin count scripts/build/build-world.mjs's
  // chunkInstanceRecords call for buildings uses — see
  // tests/building-archetype-count.test.ts.
  const buildingMeshes = Array.from({ length: 8 }, (_, archetype) =>
    [0, 1].map((lod) => createBuildingArchetypeMesh(device, archetype, lod as 0 | 1)));
  const lampMesh = createLampMesh(device);
  const barrierMesh = createBarrierMesh(device);
  const signMesh = createSignMesh(device);
  return {
    terrainMeshes, polarCapMesh, waterMeshes, roadMesh, hiddenConnectionMesh, waterwayMesh,
    treeMeshes, buildingMeshes, lampMesh, barrierMesh, signMesh,
  };
}
