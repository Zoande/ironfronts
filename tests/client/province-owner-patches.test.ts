import { describe, expect, it } from 'vitest';
import { createProvinceOwnerPatchCollector } from '../../src/app/province-owner-patches';

describe('incremental province ownership projection', () => {
  it('sends one complete initial snapshot then only changed provinces', () => {
    const collect = createProvinceOwnerPatchCollector();
    const starting = Object.fromEntries(Array.from({ length: 3_303 }, (_, i) => [i, i % 200]));
    expect(collect(starting)).toHaveLength(3_303);
    expect(collect(starting)).toEqual([]);
    const capture = { ...starting, 112: 3, 224: 4 };
    expect(collect(capture)).toEqual([
      { provinceId: 112, countryId: 3 },
      { provinceId: 224, countryId: 4 },
    ]);
    expect(collect({ ...capture })).toEqual([]);
  });

  it('does not even enumerate thousands of provinces when the delta shares the owner map', () => {
    const collect = createProvinceOwnerPatchCollector();
    let scans = 0;
    const owners = new Proxy({ 0: 1, 1: 2, 2: 3 }, {
      ownKeys(target) { scans++; return Reflect.ownKeys(target); },
    });
    expect(collect(owners)).toHaveLength(3);
    expect(scans).toBe(1);
    for (let i = 0; i < 500; i++) expect(collect(owners)).toEqual([]);
    expect(scans).toBe(1);
  });

  it('treats a new connection baseline as a change without re-uploading unchanged ownership', () => {
    const collect = createProvinceOwnerPatchCollector();
    collect({ 1: 1, 2: 2 });
    expect(collect({ 1: 1, 2: 2 })).toEqual([]);
    expect(collect({ 1: 2, 2: 2 })).toEqual([{ provinceId: 1, countryId: 2 }]);
  });
});
