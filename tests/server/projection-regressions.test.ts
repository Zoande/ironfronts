import { describe, expect, it } from 'vitest';
import { projectFor } from '../../apps/game-server/src/projection';
import { projectionSchema, serverMessageSchema } from '../../packages/protocol/src/server-schema';
import { army, fixture } from '../helpers/simulation';
import { emptyStockpile } from '../../src/game/game-state';

describe('public Power and aircraft protocol projections', () => {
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
