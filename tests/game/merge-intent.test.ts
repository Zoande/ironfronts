import { describe, expect, it } from 'vitest';
import { army, fixture } from '../helpers/simulation';
import { mergeCoLocatedFormations, mergeFormationAt } from '../../src/game/units/formation-merging';
import { applyCommand } from '../../src/game/commands';
import { parseGameState } from '../../src/game/state-schema';
import { generatedArmyName, type ArmyStack } from '../../src/game/units/army';
import { unitType } from '../../src/game/units/unit-catalog';

const permutations = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const generated = (stack: ArmyStack) => { stack.nameOrigin = { kind: 'generated' }; return stack; };

describe('merge stance from original input unit counts', () => {
  for (const method of ['co-location', 'arrival'] as const) {
    it.each(permutations)(`${method} ignores accumulated sizes for input order %j`, (...order) => {
      const c = fixture();
      const stacks = [3, 4, 6].map((count, i) => generated(army(`input-${i}`, 1, 100, 100, 0, 'infantry', count)));
      stacks[0].stance = stacks[1].stance = 'defend';
      stacks[2].stance = 'attack';
      stacks.forEach((stack, i) => { stack.name = `Auto ${i}`; stack.supply = (i + 1) * 100; });
      c.state.armies = Object.fromEntries(order.map(i => [stacks[i].id, stacks[i]]));
      if (method === 'co-location') mergeCoLocatedFormations(c);
      else mergeFormationAt(c, stacks[order[2]]);
      const merged = Object.values(c.state.armies);
      expect(merged).toHaveLength(1);
      expect(merged[0]).toMatchObject({ stance: 'attack', name: 'Auto 2', supply: 600,
        units: [{ typeId: 'infantry', count: 13, hp: 1300 }] });
    });
  }

  it('uses count rather than hull HP and breaks equal-count ties by original army id', () => {
    for (const reversed of [false, true]) {
      const c = fixture();
      const a = generated(army('a', 1, 700, 100, 0, 'destroyer', 2));
      const b = generated(army('b', 1, 700, 100, 0, 'battleship', 2));
      a.status = b.status = 'atSea'; a.stance = 'retreat'; b.stance = 'attack';
      c.state.armies = Object.fromEntries((reversed ? [b, a] : [a, b]).map(stack => [stack.id, stack]));
      mergeCoLocatedFormations(c);
      expect(Object.values(c.state.armies)[0].stance).toBe('retreat');
    }
  });
});

describe('custom army names through merges and saves', () => {
  it('keeps the oldest custom name regardless of size, surviving id, and later merges', () => {
    const c = { ...fixture(), wallTimeMs: 100 };
    const small = generated(army('small', 1, 100, 100, 0, 'infantry', 1));
    const large = generated(army('large', 1, 100, 100, 0, 'infantry', 10));
    c.state.armies = { large, small };
    expect(applyCommand(c, { type: 'renameArmy', countryId: 1, armyId: small.id, name: 'Old Guard' }).ok).toBe(true);
    c.wallTimeMs = 200;
    expect(applyCommand(c, { type: 'renameArmy', countryId: 1, armyId: large.id, name: 'New Guard' }).ok).toBe(true);
    mergeCoLocatedFormations(c);
    expect(large.name).toBe('Old Guard');
    expect(large.nameOrigin).toEqual({ kind: 'custom', namedAtEpochMs: 100, armyId: 'small' });
    c.state = parseGameState(JSON.parse(JSON.stringify(c.state)));
    const third = generated(army('third', 1, 100, 100, 0, 'infantry', 20));
    c.state.armies.third = third; c.wallTimeMs = 300;
    applyCommand(c, { type: 'renameArmy', countryId: 1, armyId: third.id, name: 'Third Guard' });
    mergeFormationAt(c, third);
    expect(Object.values(c.state.armies)[0].name).toBe('Old Guard');
    expect(Object.values(c.state.armies)[0].nameOrigin).toEqual({ kind: 'custom', namedAtEpochMs: 100, armyId: 'small' });
  });

  it('explicit custom naming beats a generated name even when the text looks automatic', () => {
    const c = { ...fixture(), wallTimeMs: 50 };
    const named = generated(army('named', 1, 100, 100, 0, 'infantry', 1)); named.name = '1st Army';
    const bigger = generated(army('bigger', 1, 100, 100, 0, 'infantry', 10));
    c.state.armies = { bigger, named };
    applyCommand(c, { type: 'renameArmy', countryId: 1, armyId: named.id, name: '1st Army' });
    c.wallTimeMs = 500;
    applyCommand(c, { type: 'renameArmy', countryId: 1, armyId: named.id, name: '1st Army' });
    expect(named.nameOrigin).toMatchObject({ kind: 'custom', namedAtEpochMs: 50 });
    mergeCoLocatedFormations(c);
    expect(bigger.name).toBe('1st Army');
    expect(bigger.nameOrigin?.kind).toBe('custom');
  });

  it('preserves unknown legacy names as older custom names and recognizes deterministic automatic forms', () => {
    const c = fixture();
    const labels = ['1st Army', '22 Garrison', 'Detachment 10', generatedArmyName(`${unitType('infantry').name} Det.`),
      generatedArmyName('Detachment 100000'), 'Veteran Guard'];
    c.state.armies = Object.fromEntries(labels.map((label, i) => {
      const stack = army(`legacy-${i}`); stack.name = label; return [stack.id, stack];
    }));
    const saved = parseGameState(JSON.parse(JSON.stringify(c.state)));
    for (let i = 0; i < 5; i++) expect(saved.armies[`legacy-${i}`].nameOrigin).toEqual({ kind: 'generated' });
    expect(saved.armies['legacy-5'].nameOrigin).toEqual({ kind: 'custom', namedAtEpochMs: 0, armyId: 'legacy-5', legacy: true });
    expect(parseGameState(JSON.parse(JSON.stringify(saved))).armies).toEqual(saved.armies);
    const newer = generated(army('newer')); newer.name = 'New Guard';
    newer.nameOrigin = { kind: 'custom', namedAtEpochMs: 100, armyId: newer.id };
    c.state.armies = { newer, old: saved.armies['legacy-5'] };
    mergeCoLocatedFormations(c);
    expect(Object.values(c.state.armies)[0].name).toBe('Veteran Guard');
  });

  it('deterministically resolves equal naming times by original naming id', () => {
    for (const reversed of [false, true]) {
      const c = fixture();
      const a = army('survivor-z'), b = army('survivor-a');
      a.name = 'Older Identity'; b.name = 'Other Identity';
      a.nameOrigin = { kind: 'custom', namedAtEpochMs: 100, armyId: 'original-a' };
      b.nameOrigin = { kind: 'custom', namedAtEpochMs: 100, armyId: 'original-z' };
      c.state.armies = Object.fromEntries((reversed ? [b, a] : [a, b]).map(stack => [stack.id, stack]));
      mergeCoLocatedFormations(c);
      expect(Object.values(c.state.armies)[0].name).toBe('Older Identity');
    }
  });
});
