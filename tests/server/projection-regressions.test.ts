import { describe, expect, it } from 'vitest';
import { projectFor } from '../../apps/game-server/src/projection';
import { projectionSchema, serverMessageSchema } from '../../packages/protocol/src/server-schema';
import { army, fixture } from '../helpers/simulation';
import { emptyStockpile } from '../../src/game/game-state';
import { makeGroup } from '../../src/game/units/army';
import { applyDelta } from '../../src/client/replica-store';
import { GameSession } from '../../src/game/game-session';
import { diffProjection } from '../../apps/game-server/src/projection-delta';

describe('public Power and aircraft protocol projections', () => {
  it('projects current upkeep from the first snapshot and after a refresh without charging for elapsed time', () => {
    const { state, world } = fixture();
    Object.assign(state, { economyEnabled: true });
    state.provinceEconomies = Object.fromEntries(world.provinces.map(({ id }) => [id, {
      resource: 'food', baseProduction: { ...emptyStockpile(), food: 1 }, productionCapacity: 1, constructionCapacity: 1,
    }]));
    const country = state.countries[1];
    country.stockpile = { ...emptyStockpile(), funds: 100, oil: 10 };
    country.coverage = { funds: 1, food: .5, metal: 1, oil: 1 };
    const infantry = army('infantry', 1, 100, 100, 0, 'infantry', 4);
    const fighter = army('fighter', 1, 100, 100, 0, 'light-fighter', 2);
    fighter.air = { mode: 'grounded', homeProvinceId: 10 };
    state.armies = { infantry, fighter };
    state.provinceBuildings[10].airbase = 1;
    const session = GameSession.restore(state, world, 1);
    const first = projectFor(session.state, world, session.graph, 1);
    const initial = projectionSchema.parse(first).ownCountry!;
    expect(initial.upkeep).toMatchObject({ funds: 10, food: 2, manpower: 0, stone: 0, oil: 3.5 });
    expect(initial.netIncome?.oil).toBeLessThan(0);
    expect(initial.coverage?.food).toBe(.5);
    expect(initial.stockpile).toEqual(country.stockpile);
    expect(session.state.countries[1].supplyPayment).toBeUndefined();

    session.state.armies.fighter.air!.mode = 'airborne';
    session.refreshDerivedState();
    const next = projectFor(session.state, world, session.graph, 1);
    const delta = serverMessageSchema.parse({ type: 'delta', fromRevision: 1, revision: 2,
      delta: diffProjection(first, next), events: [] });
    expect(delta).toMatchObject({ delta: { changed: { ownCountry: { upkeep: { oil: 7 }, stockpile: country.stockpile } } } });
  });

  it('counts current controlled territory consistently for owners and other players after a capture', () => {
    const { state, world, graph } = fixture();
    const before = projectFor(state, world, graph, 1);
    state.provinceOwners[13] = 2;
    const first = projectFor(state, world, graph, 1);
    const second = projectFor(state, world, graph, 2);
    expect(first.countries[1].power?.territory).toBe(before.countries[1].power!.territory - 1_200);
    expect(first.countries[2].power?.territory).toBe(1_200);
    expect(first.countries[1].power).toEqual(first.ownCountry?.power);
    expect(second.countries[2].power).toEqual(second.ownCountry?.power);
    expect(first.countries[2].power).toEqual(second.countries[2].power);
  });

  it('retains aircraft combat values and owner-only pending orders through wire parsing', () => {
    const { state, world, graph } = fixture();
    for (const country of Object.values(state.countries)) {
      country.upkeep = emptyStockpile(); country.netIncome = emptyStockpile();
    }
    const fighter = army('fighter', 1, 100, 100, 0, 'light-fighter', 1);
    fighter.air = { mode: 'grounded', homeProvinceId: 10, queued: { kind: 'patrol', center: { x: 120, z: 110 } } };
    state.armies.fighter = fighter;
    state.provinceBuildings[10].airbase = 1;
    const own = projectFor(state, world, graph, 1);
    const parsed = projectionSchema.parse(own);
    expect(own.armies.fighter.composition?.combatProfile?.attack.aircraft).toBeGreaterThan(0);
    expect(parsed.armies.fighter.composition?.combatProfile).toEqual(own.armies.fighter.composition?.combatProfile);
    expect(parsed.armies.fighter.air?.pendingMission).toEqual(fighter.air.queued);
    const foreign = projectionSchema.parse(projectFor(state, world, graph, 2));
    expect(foreign.armies.fighter.air?.pendingMission).toBeUndefined();
    fighter.air.queued = undefined;
    fighter.air.groundOrder = { x: 300, z: 100, confirmed: [] };
    const ground = projectionSchema.parse(projectFor(state, world, graph, 1));
    expect(ground.armies.fighter.air?.pendingGroundOrder).toEqual({ x: 300, z: 100 });
    expect(projectionSchema.parse(projectFor(state, world, graph, 2)).armies.fighter.air?.pendingGroundOrder).toBeUndefined();
    const delta = serverMessageSchema.parse({ type: 'delta', fromRevision: 1, revision: 2,
      delta: { changed: {}, upserts: { armies: { fighter: own.armies.fighter } }, removals: {}, redactions: [] }, events: [] });
    expect(delta).toMatchObject({ type: 'delta', delta: { upserts: { armies: {
      fighter: { composition: { combatProfile: own.armies.fighter.composition?.combatProfile } },
    } } } });
  });
});

describe('province and contact reconnaissance', () => {
  it('shares province output and building totals, granting and dropping precise intel with the inner vision range', () => {
    const { state, world, graph } = fixture();
    Object.assign(state, { fogOfWar: true });
    for (const country of Object.values(state.countries)) {
      country.upkeep = emptyStockpile(); country.netIncome = emptyStockpile();
    }
    Object.assign(world, { provinceAt: (x: number) => x < 200 ? 10 : 11 });
    state.provinceOwners[11] = 2;
    state.provinceBuildings[11] = { barracks: 3, tankPlant: 0, ordnance: 0, missileSite: 0, industry: 2 };
    state.provinceEconomies = { 11: {
      resource: 'metal', baseProduction: { ...emptyStockpile(), funds: 10, metal: 20, manpower: 4 },
      productionCapacity: 1, constructionCapacity: 1,
    } };
    state.productionQueues[11] = [{
      id: 'ord-1', unitTypeId: 'infantry', ownerCountryId: 2, totalWork: 10, progressWork: 4, paidCost: { funds: 350 },
    }];
    state.constructionQueues[11] = [{
      id: 'bld-2', buildingId: 'fort', ownerCountryId: 2, targetTier: 2, totalWork: 14, progressWork: 5, paidCost: { stone: 450 },
    }];
    state.rallyPoints[11] = { x: 310, z: 100 };
    const project = () => projectionSchema.parse(projectFor(state, world, graph, 1));
    const unknown = project();
    expect(unknown.provinceEconomies?.[11]).toEqual(projectionSchema.parse(projectFor(state, world, graph, 2)).provinceEconomies?.[11]);
    expect(unknown.provinceEconomies?.[11]?.amount).toBeGreaterThan(0);
    // Higher levels count as one completed building. Queued forts are not counted.
    expect(unknown.provinceBuildingCounts?.[11]).toBe(2);
    expect(unknown.provinceBuildings[11]).toBeUndefined();
    expect(unknown.productionQueues[11]).toBeUndefined();
    expect(unknown.constructionQueues[11]).toBeUndefined();

    const scout = state.armies.scout = army('scout', 1, 150, 100, 0, 'infantry', 1);
    expect(project().provinceBuildings[11]).toBeUndefined(); // outer range only
    scout.x = 240;
    const scouted = project();
    expect(scouted.provinceBuildings[11]).toMatchObject({ barracks: 3, industry: 2 });
    expect(scouted.productionQueues[11]).toMatchObject([{ unitTypeId: 'infantry', progressWork: 4, totalWork: 10, workRate: 4 }]);
    expect(scouted.constructionQueues[11]).toMatchObject([{ buildingId: 'fort', targetTier: 2, progressWork: 5, totalWork: 14, workRate: 1 }]);
    expect(scouted.rallyPoints[11]).toBeUndefined();
    expect(scouted.provinceActions[11]).toBeUndefined();
    const raw = projectFor(state, world, graph, 1);
    expect(raw.productionQueues[11][0]).not.toHaveProperty('paidCost');
    expect(raw.constructionQueues[11][0]).not.toHaveProperty('paidCost');

    scout.x = 100;
    const obscured = project();
    const update = serverMessageSchema.parse({ type: 'delta', fromRevision: 1, revision: 2,
      delta: diffProjection(scouted, obscured), events: [] });
    expect(update.type).toBe('delta');
    if (update.type !== 'delta') throw new Error('Expected province intel redactions');
    expect(update.delta.redactions).toEqual(expect.arrayContaining(['provinceBuildings.11', 'productionQueues.11', 'constructionQueues.11']));
    const replica = applyDelta(scouted, update.delta);
    expect(replica.provinceBuildings[11]).toBeUndefined();
    expect(replica.productionQueues[11]).toBeUndefined();
    expect(replica.constructionQueues[11]).toBeUndefined();
    expect(replica.provinceEconomies?.[11]).toEqual(unknown.provinceEconomies?.[11]);
    expect(replica.provinceBuildingCounts?.[11]).toBe(2);
  });

  it('requires matching reveal before counting or identifying a concealed group', () => {
    const { state, world, graph } = fixture();
    Object.assign(state, { fogOfWar: true });
    for (const country of Object.values(state.countries)) {
      country.upkeep = emptyStockpile(); country.netIncome = emptyStockpile();
    }
    Object.assign(world, { provinceAt: (x: number) => x < 200 ? 10 : 11 });
    state.provinceOwners[11] = 2;
    const scout = state.armies.scout = army('scout', 1, 150, 100, 0, 'infantry');
    const foreign = state.armies.enemy = army('enemy', 2, 300, 100, 1, 'infantry', 3);
    foreign.units.push(makeGroup('infantry-l2', 4), makeGroup('anti-air', 5), makeGroup('militia-l2', 6));
    const observe = () => projectionSchema.parse(projectFor(state, world, graph, 1)).armies.enemy;
    expect(observe()).toMatchObject({ contact: 'contact', contactTypeCount: 2, composition: null, status: 'unknown' });
    scout.units = [makeGroup('armored-car', 1)];
    scout.x = 130;
    expect(observe()).toMatchObject({ contact: 'contact', contactTypeCount: 2, composition: null });

    // A firing reveal, including one inherited by a merge, does not identify concealed troops.
    foreign.revealedUntilHours = 1;
    expect(observe()).toMatchObject({ contact: 'contact', contactTypeCount: 2, composition: null });
    scout.x = 240;
    expect(observe()).toMatchObject({ contact: 'visible', composition: {
      unitCount: 12, groups: [{ typeId: 'infantry' }, { typeId: 'infantry-l2' }, { typeId: 'anti-air' }],
    } });

    scout.x = 130;
    for (const id of ['armored-car-l2', 'armored-car-l3']) {
      scout.units = [makeGroup(id, 1)];
      expect(observe()).toMatchObject({ contact: 'contact', contactTypeCount: 3, composition: null });
    }
    scout.units = [makeGroup('armored-car-l2', 1)];
    scout.x = 240;
    expect(observe()).toMatchObject({ contact: 'visible', composition: {
      unitCount: 18, groups: [{ typeId: 'infantry' }, { typeId: 'infantry-l2' }, { typeId: 'anti-air' }, { typeId: 'militia-l2' }],
    } });
    expect(observe().contactTypeCount).toBeUndefined();

    foreign.units = [makeGroup('militia-l2', 6)];
    scout.units = [makeGroup('armored-car', 1)];
    expect(observe()).toMatchObject({ contact: 'contact', contactTypeCount: 0, composition: null });
    foreign.revealedUntilHours = undefined;
    expect(observe()).toBeUndefined();
    scout.x = 1_000;
    expect(observe()).toBeUndefined();
  });
});
