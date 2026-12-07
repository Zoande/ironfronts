import { describe, expect, it } from 'vitest';
import { projectFor } from '../../apps/game-server/src/projection';
import { projectionSchema, serverMessageSchema } from '../../packages/protocol/src/server-schema';
import { army, fixture } from '../helpers/simulation';
import { emptyStockpile } from '../../src/game/game-state';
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
