import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadWorld } from '../../apps/game-server/src/world-loader';

describe('authoritative world identity', () => {
  it('changes when declared province adjacency changes and still recognizes the older incomplete identity', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'ironfronts-world-identity-'));
    const put = (name: string, value: string | Uint8Array) => writeFile(path.join(directory, name), value);
    const bytes = (value: Uint32Array | Uint16Array | Float32Array) => new Uint8Array(value.buffer);
    try {
      await Promise.all([
        put('world.json', JSON.stringify({ version: 1, world: { width: 200, height: 100 },
          politics: { countries: [{ id: 1, name: 'A', color: '#f00', capitalProvinceId: 0 }, { id: 2, name: 'B', color: '#00f', capitalProvinceId: 1 }],
            adjacency: { url: 'province-adjacency.u32' } },
          fields: { provinceIds: { url: 'province-ids.u16', width: 2, height: 1 }, surface: { url: 'surface.rgba8', width: 2, height: 1 } } })),
        put('province-details.json', JSON.stringify({ provinces: [
          { id: 0, center: [50, 50], terrainId: 4, population: 10_000, coastal: false },
          { id: 1, center: [150, 50], terrainId: 4, population: 10_000, coastal: false },
        ] })),
        put('province-owners.u32', bytes(new Uint32Array([0, 1, 2]))),
        put('province-ids.u16', bytes(new Uint16Array([1, 2]))),
        put('surface.rgba8', new Uint8Array([4, 0, 0, 255, 4, 0, 0, 255])),
        put('height.f32', bytes(new Float32Array([0, 0]))),
        put('connections.f32', bytes(new Float32Array([50, 50, 150, 50, 1, 0, 0, 0]))),
        put('province-adjacency.u32', bytes(new Uint32Array([1, 2]))),
      ]);
      const before = await loadWorld(directory);
      await put('province-adjacency.u32', bytes(new Uint32Array([])));
      const after = await loadWorld(directory);
      expect(before.world.landNeighbors?.get(0)).toEqual([1]);
      expect(after.world.landNeighbors?.size).toBe(0);
      expect(before.artifactHashes['province-adjacency.u32']).toMatch(/^[a-f0-9]{64}$/);
      expect(before.hash).not.toBe(after.hash);
      expect(before.previousHash).toBe(after.previousHash);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
