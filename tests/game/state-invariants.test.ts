import { describe, expect, it } from 'vitest';
import { validateWorldState } from '../../src/game/state-invariants';
import { parseGameState } from '../../src/game/state-schema';
import { GAME_STATE_VERSION } from '../../src/game/game-state';
import { fixture, army } from '../helpers/simulation';
import { cancelProvinceOrder } from '../../src/game/commands/cancel-province-order';
import { createTransportManifestation } from '../../src/game/naval/transport';

describe('restored state invariants', () => {
  it('rejects off-edge positions, invalid queue owners, relations, and stale counters', () => {
    const cases = [
      (ctx: ReturnType<typeof fixture>) => { ctx.state.armies.a = { ...army(), x: 150, z: 160, edge: { from: 0, to: 1 } }; },
      (ctx: ReturnType<typeof fixture>) => { ctx.state.productionQueues[10] = [{ id: 'ord-11', ownerCountryId: 2, unitTypeId: 'infantry', progressHours: 0, totalHours: 1 }]; },
      (ctx: ReturnType<typeof fixture>) => { ctx.state.provinceOwners[10] = 0; ctx.state.rallyPoints[10] = { x: 100, z: 100 }; },
      (ctx: ReturnType<typeof fixture>) => { ctx.state.relations['2:1'] = 'war'; },
      (ctx: ReturnType<typeof fixture>) => { ctx.state.armies['army-12'] = army('army-12'); ctx.state.nextArmyId = 12; },
    ];
    for (const corrupt of cases) {
      const ctx = fixture(); corrupt(ctx);
      expect(() => validateWorldState(ctx)).toThrow();
    }
  });

  it('strips retired and unknown fields from a current save', () => {
    const ctx = fixture();
    const old = structuredClone(ctx.state) as unknown as Record<string, unknown>;
    old.version = GAME_STATE_VERSION;
    (old.clock as Record<string, unknown>).gameTimeHours = 1;
    (old.clock as Record<string, unknown>).combatCadence = 99;
    old.provinceDevastation = { 10: 2 };
    old.outcome = { result: 'victory', reason: 'done', atGameHours: 1 };
    const crossing = army();
    crossing.status = 'embarking';
    crossing.navalCrossing = { fromNodeId: 0, toNodeId: 1, hoursRemaining: 1 };
    old.armies = { a: crossing };
    const migrated = parseGameState(old);
    expect(migrated.version).toBe(GAME_STATE_VERSION);
    expect(migrated.clock.gameTimeHours).toBe(1);
    expect(migrated.clock).not.toHaveProperty('combatCadence');
    expect(migrated.provinceDevastation?.[10]).toBe(2);
    expect(migrated).not.toHaveProperty('outcome');
    expect(migrated.armies.a.navalCrossing?.hoursRemaining).toBe(1);
    expect(parseGameState(migrated).clock.gameTimeHours).toBe(1);
  });

  it('converts legacy engineers and clears retired construction and research', () => {
    const ctx = fixture();
    const legacy = {
      ...ctx.state,
      armies: { a: {
        ...army(), status: 'extracting', extractingNodeId: 7,
        units: [...army().units, { typeId: 'engineer', count: 2, hp: 80, experience: 0 }],
      } },
      countries: {
        ...ctx.state.countries,
        1: { ...ctx.state.countries[1], researchSlots: [
          { branch: 'resources', targetLevel: 2, progressHours: 3, totalHours: 6 },
          { branch: 'training', targetLevel: 2, progressHours: 3, totalHours: 6 },
        ] },
      },
      constructionQueues: { 10: [
        { id: 'bld-1', buildingId: 'mine', ownerCountryId: 1, totalWork: 4, progressWork: 2 },
      ] },
    };
    const restored = parseGameState(legacy);
    expect(restored.armies.a.status).toBe('idle');
    expect(restored.armies.a.units).toEqual([{ typeId: 'infantry', count: 5, hp: 400, experience: 0 }]);
    expect(restored.armies.a).not.toHaveProperty('extractingNodeId');
    expect(restored.constructionQueues[10]).toBeUndefined();
    expect(restored.countries[1].researchSlots).toEqual([null, null]);
  });

  it('compresses legacy building tiers once and preserves the price and progress of retained orders', () => {
    const ctx = fixture();
    const legacy = { ...ctx.state, buildingBalanceVersion: undefined };
    Object.assign(legacy.provinceBuildings[10], { barracks: 2, tankPlant: 8, ordnance: 5, fort: 4, aircraftFactory: 3 });
    legacy.constructionQueues[10] = [
      { id: 'bld-1', buildingId: 'barracks', ownerCountryId: 1, targetTier: 3, progressWork: 7, totalWork: 14 },
      { id: 'bld-2', buildingId: 'barracks', ownerCountryId: 1, targetTier: 4, progressWork: 13, totalWork: 26 },
      { id: 'bld-3', buildingId: 'barracks', ownerCountryId: 1, targetTier: 5, progressWork: 0, totalWork: 42 },
    ];
    const fundsBefore = legacy.countries[1].stockpile.funds;
    const restored = parseGameState(legacy);
    expect(restored.provinceBuildings[10]).toMatchObject({ barracks: 2, tankPlant: 5, ordnance: 3, fort: 4, aircraftFactory: 3 });
    expect(restored.constructionQueues[10]).toEqual([
      { id: 'bld-2', buildingId: 'barracks', ownerCountryId: 1, targetTier: 3, progressWork: 13, totalWork: 26,
        paidCost: { funds: 2_600, stone: 650 } },
    ]);
    expect(restored.countries[1].stockpile.funds).toBe(fundsBefore + 1_700 + 4_000);
    const reloaded = parseGameState(restored);
    expect(reloaded.provinceBuildings).toEqual(restored.provinceBuildings);
    expect(reloaded.constructionQueues).toEqual(restored.constructionQueues);
    expect(reloaded.countries[1].stockpile).toEqual(restored.countries[1].stockpile);

    const result = cancelProvinceOrder({ ...ctx, state: reloaded }, {
      type: 'cancelProvinceOrder', queue: 'construction', provinceId: 10, countryId: 1, orderId: 'bld-2',
    });
    expect(result.ok).toBe(true);
    expect(reloaded.countries[1].stockpile.funds).toBe(fundsBefore + 1_700 + 4_000 + 1_300);
  });

  it('refunds the original price of older airbase and factory orders after repricing', () => {
    const ctx = fixture();
    const legacy = { ...ctx.state, buildingBalanceVersion: undefined };
    legacy.constructionQueues[10] = [
      { id: 'bld-runway', buildingId: 'airbase', ownerCountryId: 1, totalWork: 7, progressWork: 3.5 },
    ];
    legacy.constructionQueues[11] = [
      { id: 'bld-factory', buildingId: 'aircraftFactory', ownerCountryId: 1, totalWork: 84, progressWork: 42, targetTier: 4 },
    ];
    const restored = parseGameState(legacy);
    expect(restored.constructionQueues[10][0].paidCost).toEqual({ funds: 2500, stone: 500, metal: 200 });
    expect(restored.constructionQueues[11][0].paidCost).toEqual({ funds: 15000, stone: 3500, metal: 1800 });
    for (const [provinceId, orderId] of [[10, 'bld-runway'], [11, 'bld-factory']] as const) {
      expect(cancelProvinceOrder({ ...ctx, state: restored }, {
        type: 'cancelProvinceOrder', queue: 'construction', provinceId, countryId: 1, orderId,
      }).ok).toBe(true);
    }
    expect(restored.countries[1].stockpile).toMatchObject({ funds: 8750, stone: 2000, metal: 1000 });
  });

  it('rejects a persisted transport whose ship pool disagrees with its cargo HP', () => {
    const ctx = fixture();
    const crossing = army();
    crossing.status = 'embarking';
    crossing.navalCrossing = { fromNodeId: 0, toNodeId: 1, hoursRemaining: 1 };
    crossing.transport = createTransportManifestation(crossing, 1);
    crossing.transport.cargo[0].shipHp[0] = 1;
    ctx.state.armies = { a: crossing };
    expect(() => parseGameState(ctx.state)).toThrow(/transport manifestation/i);
  });

  it.each(['embarking', 'atSea', 'disembarking'] as const)(
    'restores an expired legacy %s timer without discarding the convoy or its cargo', status => {
      const ctx = fixture();
      const crossing = army();
      crossing.status = status;
      crossing.navalCrossing = { fromNodeId: 0, toNodeId: 1, hoursRemaining: -0.125 };
      crossing.transport = createTransportManifestation(crossing, 1);
      ctx.state.armies = { a: crossing };
      const restored = parseGameState(ctx.state);
      expect(restored.armies.a.status).toBe(status);
      expect(restored.armies.a.navalCrossing).toEqual({ fromNodeId: 0, toNodeId: 1, hoursRemaining: 0 });
      expect(restored.armies.a.units).toEqual(crossing.units);
      expect(restored.armies.a.transport).toEqual(crossing.transport);
      expect(parseGameState(restored).armies.a).toEqual(restored.armies.a);
    },
  );

  it.each([NaN, Infinity, -Infinity])('still rejects a non-finite crossing timer (%s)', hoursRemaining => {
    const ctx = fixture();
    const crossing = army();
    crossing.status = 'embarking';
    crossing.navalCrossing = { fromNodeId: 0, toNodeId: 1, hoursRemaining };
    crossing.transport = createTransportManifestation(crossing, 1);
    ctx.state.armies = { a: crossing };
    expect(() => parseGameState(ctx.state)).toThrow();
  });
});
