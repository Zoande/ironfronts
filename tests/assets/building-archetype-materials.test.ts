import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FLORA, TOWN_MESHES } from '../../unit-art/scene/catalog';
import { townMesh, roadsideMesh } from '../../src/rendering/scenery/town';
import { floraMesh } from '../../src/rendering/scenery/flora';
import { M } from '../../src/shaders/scenery-materials';

type SceneMesh = ReturnType<typeof townMesh>;

function checkMesh({ vertices: v, indices: f }: SceneMesh, plot = false) {
  expect(f.length % 6).toBe(0);
  expect(f.length).toBeGreaterThan(0);
  expect(v.length % 7).toBe(0);
  expect(v.every(Number.isFinite)).toBe(true);
  expect(f.every(i => i * 7 < v.length)).toBe(true);
  const materials = new Set<number>();
  const limit = Object.keys(M).length;
  let radius = 0, top = 0;
  for (let i = 0; i < v.length; i += 7) {
    radius = Math.max(radius, Math.abs(v[i]), Math.abs(v[i + 2]));
    top = Math.max(top, v[i + 1]);
    if (Math.hypot(v[i + 3], v[i + 4], v[i + 5]) < 0.001) throw new Error('Empty normal at ' + i);
    const id = v[i + 6];
    if (!Number.isInteger(id) || id < 0 || (id & 63) >= limit) throw new Error('Invalid paint ' + id);
    materials.add(id & 63);
  }
  expect(top).toBeGreaterThan(0.1);
  if (plot) expect(radius).toBeLessThan(0.525); // small tolerances for fenders and mooring posts
  return materials;
}

describe('authored campaign geometry', () => {
  it('uses different geometry for every town and species, checked independently of paint and normals', () => {
    const shapes = new Set<string>();
    for (const mesh of [...TOWN_MESHES.map(n => townMesh(n, 0)), ...FLORA.map(n => floraMesh(n, 0))]) {
      const positions = mesh.vertices.filter((_, i) => i % 7 < 3);
      shapes.add(createHash('sha256').update(positions).digest('hex'));
    }
    expect(shapes.size).toEqual(TOWN_MESHES.length + FLORA.length);
  });

  it.each(TOWN_MESHES)('%s stays on its plot, with distinct details and materials', name => {
    const close = townMesh(name, 0), mid = townMesh(name, 1), far = townMesh(name, 2);
    expect(checkMesh(close, true).size).toBeGreaterThanOrEqual(4);
    checkMesh(mid, true);
    checkMesh(far, true);
    expect(close.indices.length).toBeGreaterThan(mid.indices.length);
    expect(mid.indices.length).toBeGreaterThan(far.indices.length);
    expect(close.indices.length / 3).toBeLessThan(5500);
  });

  it.each(FLORA)('%s has a bounded canopy and a separate distant shape', name => {
    const close = floraMesh(name, 0), mid = floraMesh(name, 1), far = floraMesh(name, 2);
    checkMesh(close);
    checkMesh(mid);
    checkMesh(far);
    expect(close.indices.length).toBeGreaterThan(mid.indices.length);
    expect(mid.indices.length).toBeGreaterThan(far.indices.length);
    expect(far.indices.length / 3).toBeLessThanOrEqual(48);
  });

  it('keeps the landmarks, moving surfaces and light sources available to the shader', () => {
    expect(checkMesh(townMesh('clockTower', 0))).toContain(M.clock);
    expect(checkMesh(townMesh('quay', 0))).toContain(M.ochre);
    expect(checkMesh(townMesh('mill', 0))).toContain(M.deepGlass);
    expect(checkMesh(roadsideMesh('lamp', 0))).toContain(M.lamp);
    expect(townMesh('windmill', 0).vertices.some((v, i) => i % 7 === 6 && v >= 64)).toBe(true);
    for (const name of ['barrier', 'sign', 'lamp'] as const) {
      for (const level of [0, 1, 2] as const) checkMesh(roadsideMesh(name, level));
    }
  });
});
