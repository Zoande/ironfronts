import { describe, expect, it } from 'vitest';
import { projectFor } from '../../apps/game-server/src/projection';
import { createProjectionContext } from '../../apps/game-server/src/projection-context';
import { projectNationalPower } from '../../apps/game-server/src/national-power';
import { diffProjection } from '../../apps/game-server/src/projection-delta';
import { emptyStockpile } from '../../src/game/game-state';
import { makeGroup } from '../../src/game/units/army';
import { army, fixture } from '../helpers/simulation';

describe('publication-scoped shared projections', () => {
  it('rejects a context from a different campaign instead of mixing public and private data', () => {
    const first = fixture();
    const other = fixture();
    const context = createProjectionContext(other.state, other.world);
    expect(() => projectFor(first.state, first.world, first.graph, 1, 1, 123, undefined, context))
      .toThrow('different campaign');
  });
  it('shares public computations without crossing private stockpile, order or camouflage boundaries', () => {
    const { state, world, graph } = fixture();
    Object.assign(state, { fogOfWar: true });
    Object.assign(world, { provinceAt: (x: number) => x < 200 ? 10 : 11 });
    state.provinceOwners[11] = 2;
    state.countries[1].stockpile.funds = 1_234;
    state.countries[2].stockpile.funds = 5_678;
    state.armies.scout = army('scout', 1, 150, 100, 0, 'infantry');
    state.armies.enemy = army('enemy', 2, 300, 100, 1, 'militia-l2', 6);
    state.armies.enemy.queuedOrders = [{ kind: 'move', x: 500, z: 100 }];
    state.diplomacyMessages = { secret: { id: 'secret', fromCountryId: 2, toCountryId: 3,
      body: 'Private negotiation', sentAtTick: state.simulationTick } };
    const shared = createProjectionContext(state, world);
    const project = (viewer: number) => projectFor(state, world, graph, viewer, 1, 123, undefined, shared);
    const first = project(1);
    const second = project(2);
    expect(first).toEqual(projectFor(state, world, graph, 1, 1, 123));
    expect(second).toEqual(projectFor(state, world, graph, 2, 1, 123));
    expect(first.armies.enemy).toBeUndefined();
    expect(first.ownCountry).toMatchObject({ stockpile: { funds: 1_234 } });
    expect(second.ownCountry).toMatchObject({ stockpile: { funds: 5_678 } });
    expect(second.armies.enemy.queuedOrders).toHaveLength(1);
    expect(first.diplomacy?.messages).toEqual([]);
    expect(second.diplomacy?.messages).toHaveLength(1);
  });

  it('detaches retained snapshots and observes captures, damage and construction without advancing the tick', () => {
    const { state, world, graph } = fixture();
    const unit = state.armies.own = army('own', 1, 100, 100, 0);
    state.provinceEconomies = { 10: { resource: 'metal', baseProduction: { ...emptyStockpile(), funds: 10, metal: 20 },
      productionCapacity: 1, constructionCapacity: 1 } };
    const before = projectFor(state, world, graph, 1, 1, 123, undefined, createProjectionContext(state, world));
    const retained = structuredClone(before);
    state.provinceOwners[13] = 2;
    state.provinceBuildings[10].industry = 2;
    unit.units[0].hp /= 2;
    state.countries[1].income.funds += 10;
    const shared = createProjectionContext(state, world);
    const after = projectFor(state, world, graph, 1, 1, 123, undefined, shared);
    expect(before).toEqual(retained);
    expect(after.simulationTick).toBe(before.simulationTick);
    expect(after.countries[1].power!.military).toBeLessThan(before.countries[1].power!.military);
    expect(after.provinceEconomies![10].amount).toBeGreaterThan(before.provinceEconomies![10].amount);
    expect(after.provinceBuildingCounts![10]).toBe(2);
    expect(diffProjection(before, after)?.upserts.provinceOwners).toEqual({ 13: 2 });
    expect(after.countries[1].power).toEqual(after.ownCountry?.power);
  });

  it('preserves national power for mixed formations, damage and countries without territory', () => {
    const { state, world } = fixture();
    state.armies.alpha = army('alpha', 1, 100, 100, 0, 'infantry', 4);
    state.armies.alpha.units.push(makeGroup('light-tank', 2));
    state.armies.alpha.units[0].hp *= .37;
    state.armies.beta = army('beta', 2, 300, 100, 1, 'destroyer', 2);
    state.armies.beta.units[0].hp *= .63;
    const shared = createProjectionContext(state, world);
    for (const country of Object.values(state.countries)) {
      const controlled = world.provinces.filter(province => state.provinceOwners[province.id] === country.id);
      expect(shared.countries[country.id].power).toEqual(projectNationalPower(state, country.id, controlled));
    }
  });
});
