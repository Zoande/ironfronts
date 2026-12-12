import { afterEach, describe, expect, it, vi } from 'vitest';
import { DISTRICT_KITS, FLORA, STRUCTURE_ID, TOWN_MESHES } from '../../unit-art/scene/catalog';
import { createSceneGeometry } from '../../src/rendering/scene-geometry';
import type { WorldManifest } from '../../src/rendering/types';
import type { WorldAssetBuffers } from '../../src/rendering/world-assets';

const mockDevice = {
  createBuffer: ({ size }: { size: number }) => ({ size }),
  queue: { writeBuffer() {} },
} as unknown as GPUDevice;

function geometry(sceneryVersion?: number) {
  vi.stubGlobal('GPUBufferUsage', { VERTEX: 1, INDEX: 2, COPY_DST: 4 });
  const empty = { count: 0 };
  return createSceneGeometry(mockDevice, {
    terrain: { gridResolution: 9, sceneryVersion },
    buffers: { roadIndices: empty, hiddenConnectionIndices: empty, waterwayIndices: empty },
  } as WorldManifest, new Proxy({}, { get: () => new ArrayBuffer(4) }) as WorldAssetBuffers);
}

describe('scenery bin allocation', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('uses the entire compiler catalogue in order with three actual GPU buffers per family', () => {
    const { treeMeshes, buildingMeshes } = geometry(1);
    expect(treeMeshes).toHaveLength(FLORA.length);
    expect(buildingMeshes).toHaveLength(TOWN_MESHES.length);
    expect(TOWN_MESHES).toHaveLength(30);
    expect(FLORA).toHaveLength(16);
    for (const [i, name] of TOWN_MESHES.entries()) expect(STRUCTURE_ID[name]).toBe(i);
    for (const meshes of [...treeMeshes, ...buildingMeshes]) {
      expect(meshes).toHaveLength(3);
      for (const mesh of meshes) expect(mesh.index.size).toEqual(mesh.indexCount * 2);
    }
    const regions = Object.values(DISTRICT_KITS);
    expect(new Set(regions.map(kit => kit.join(','))).size).toBe(6);
    for (const type of regions.flat()) expect(TOWN_MESHES).toContain(type);
  });

  it('keeps the original eight building and two tree bins for an unversioned campaign', () => {
    const { buildingMeshes, treeMeshes } = geometry();
    expect(buildingMeshes).toHaveLength(8);
    expect(treeMeshes).toHaveLength(2);
  });
});
