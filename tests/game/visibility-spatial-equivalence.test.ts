import { describe, expect, it } from 'vitest';
import {
  computeArmyIntelligence, computeArmyVisibility, createArmyVisibilityContext, friendlyVisionSources,
} from '../../src/game/visibility';
import { makeGroup } from '../../src/game/units/army';
import { army, fixture } from '../helpers/simulation';

describe('shared visibility index', () => {
  it('rejects an index from another campaign', () => {
    const first = fixture();
    const other = fixture();
    const context = createArmyVisibilityContext(other.state, other.world);
    expect(() => computeArmyIntelligence(first.state, first.world, 1, undefined, context)).toThrow('different campaign');
  });
  it('matches per-army lookup across seams, treaties, camouflage, fort cover and firing reveals', () => {
    const { state, world } = fixture();
    Object.assign(state, { fogOfWar: true });
    Object.assign(world, { provinceAt: (x: number) => 10 + Math.floor(((x % world.width + world.width) % world.width) / 500) });
    state.provinceOwners = { 10: 1, 11: 2, 12: 3, 13: 2 };
    state.provinceBuildings[11] = { barracks: 1, tankPlant: 0, ordnance: 0, missileSite: 0, fort: 4 };
    state.provinceBuildings[12] = { barracks: 1, tankPlant: 0, ordnance: 0, missileSite: 0, fort: 2 };
    let seed = 41;
    const random = () => { seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0; return seed / 2 ** 32; };
    const types = ['infantry', 'militia-l2', 'armored-car', 'armored-car-l3', 'light-fighter-l3', 'anti-air', 'submarine'];
    for (let id = 0; id < 180; id++) {
      const owner = 1 + id % 3;
      const type = types[id % types.length];
      const force = state.armies[`force-${id}`] = army(`force-${id}`, owner, random() * world.width, random() * world.height, 0, type);
      force.units.push(makeGroup('militia-l2', 4));
      if (id % 5 === 0) force.revealedUntilHours = 2;
      if (type.startsWith('light-fighter')) force.air = { mode: id % 2 ? 'airborne' : 'truck' };
    }
    state.armies.seamScout = army('seamScout', 1, 1, 10, 0, 'armored-car-l3');
    state.armies.seamEnemy = army('seamEnemy', 2, world.width - 1, 10, 0, 'militia-l2');

    for (let phase = 0; phase < 8; phase++) {
      state.clock.gameTimeHours = phase;
      state.relations['1:2'] = phase % 2 ? 'allied' : 'war';
      state.treaties = phase % 3 ? { intel: { id: 'intel', fromCountryId: 3, toCountryId: 1, status: 'active',
        durationDays: 2, articles: { from: [{ kind: 'intelligence' }], to: [] }, createdAtEpochMs: 0, createdAtTick: 0 } } : {};
      const context = createArmyVisibilityContext(state, world);
      for (const viewer of [1, 2, 3]) {
        const sources = friendlyVisionSources(state, world, viewer);
        const indexed = computeArmyIntelligence(state, world, viewer, sources, context);
        const reference = computeArmyIntelligence(state, world, viewer, sources);
        expect(indexed.contacts).toEqual(reference.contacts);
        expect(indexed.partialGroups).toEqual(reference.partialGroups);
        // The visibility-only API intentionally treats a firing reveal
        // differently from composition intel; preserve both call contracts.
        expect(computeArmyVisibility(state, world, viewer, sources, undefined, context))
          .toEqual(computeArmyVisibility(state, world, viewer, sources));
      }
      // Rebuild the index at the next state boundary, including movement
      // across the wrap seam and removal of a formation.
      for (const force of Object.values(state.armies)) force.x = (force.x + 123) % world.width;
      delete state.armies[`force-${phase}`];
    }
  });

  it('keeps exact inner/outer boundaries and empty-source territorial visibility', () => {
    const { state, world } = fixture();
    Object.assign(state, { fogOfWar: true });
    Object.assign(world, { provinceAt: (x: number) => x > 500 ? 10 : 11 });
    state.provinceOwners[10] = 1;
    state.provinceOwners[11] = 2;
    for (const [index, x] of [0, 90, 90.00001, 180, 180.00001, 750].entries()) {
      state.armies[`force-${index}`] = army(`force-${index}`, 2, x, 0, 0, 'infantry');
    }
    const sources = [{ x: 0, z: 0, innerSq: 90 ** 2, outerSq: 180 ** 2 }];
    const context = createArmyVisibilityContext(state, world);
    const visible = computeArmyVisibility(state, world, 1, sources, undefined, context);
    expect([...visible.values()]).toEqual(['visible', 'visible', 'contact', 'contact', 'hidden', 'visible']);
    const empty = computeArmyIntelligence(state, world, 1, [], context);
    expect(empty).toEqual(computeArmyIntelligence(state, world, 1, []));
    expect(empty.contacts.get('force-5')).toBe('visible');
    Object.assign(state, { fogOfWar: false });
    expect(computeArmyIntelligence(state, world, 1, [], context))
      .toEqual(computeArmyIntelligence(state, world, 1));
  });
});
