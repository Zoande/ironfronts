import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { collection } from '../../unit-art/collection/catalog';
import { FACILITY_ORDER, maxFacilityTier } from '../../unit-art/scene/plots';
import { buildingStudy } from '../../src/ui/building-portraits';

it('ships an individual transparent study for each design and completed facility', () => {
  const keys = collection.map(d => d.id);
  for (const id of FACILITY_ORDER) {
    for (let tier = 1; tier <= maxFacilityTier(id); tier++) keys.push(buildingStudy(id, tier)!);
  }
  expect(keys.length).toBe(187);
  const dir = 'public/models/cards';
  expect(readdirSync(dir).sort()).toEqual(keys.map(id => id + '.webp').sort());
  const hashes = new Set<string>();
  for (const id of keys) {
    const file = readFileSync(dir + '/' + id + '.webp');
    expect(file.toString('ascii', 8, 16), id).toBe('WEBPVP8X');
    expect(file[20] & 16, id).toBe(16); // alpha plane
    expect(file.readUIntLE(24, 3) + 1, id).toBe(448);
    expect(file.readUIntLE(27, 3) + 1, id).toBe(448);
    hashes.add(createHash('sha256').update(file).digest('hex'));
  }
  expect(hashes.size).toBe(keys.length);
});

it('does not request a tier for unknown, undisclosed or out of range structures', () => {
  for (const id of ['unknown', '__proto__', 'constructor', '../shipyard']) expect(buildingStudy(id, 1)).toBeUndefined();
  for (const level of [-1, 0, NaN, 1.1, 4]) expect(buildingStudy('airbase', level)).toBeUndefined();
});
