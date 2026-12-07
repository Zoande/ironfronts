import { describe, expect, it } from 'vitest';
import { makeGroup, mergeStacks, type ArmyStack } from '../../src/game/units/army';
import { unitType } from '../../src/game/units/unit-catalog';

function stack(id: string, typeId: string): ArmyStack {
  return {
    id, ownerCountryId: 1, name: id, x: 0, z: 0, graphNodeId: 0,
    units: [makeGroup(typeId, 2)], status: 'idle', order: null,
  };
}

describe('unit level identity', () => {
  it('never merges different levels of the same unit family', () => {
    const target = stack('a', 'infantry');
    const source = stack('b', 'infantry-l2');
    mergeStacks(target, source);
    expect(target.units.map((group) => [group.typeId, group.count])).toEqual([
      ['infantry', 2], ['infantry-l2', 2],
    ]);
    expect(source.units).toEqual([]);
  });

  it('still pools groups with the exact same level id', () => {
    const target = stack('a', 'infantry-l2');
    const source = stack('b', 'infantry-l2');
    mergeStacks(target, source);
    expect(target.units).toHaveLength(1);
    expect(target.units[0].count).toBe(4);
  });
});

it('keeps militia cheaper and faster to train, with defensive fire close to equivalent infantry', () => {
  for (let level = 1; level <= 4; level += 1) {
    const suffix = level === 1 ? '' : `-l${level}`;
    const infantry = unitType(`infantry${suffix}`);
    const militia = unitType(`militia${suffix}`);
    expect(militia.buildWork).toBeCloseTo(infantry.buildWork / 3, 10);
    for (const resource of ['funds', 'manpower', 'food'] as const) {
      expect(militia.buildCost[resource]!).toBeCloseTo(infantry.buildCost[resource]! / 2, 1);
    }
    for (const armor of ['soft', 'light', 'heavy', 'ship', 'submarine'] as const) {
      expect(militia.attack[armor]).toBeCloseTo((infantry.attack[armor] ?? 0) * (2 / 3), 1);
      expect(militia.defense[armor]).toBeCloseTo((infantry.defense[armor] ?? 0) * 0.95, 1);
    }
  }
});
