/**
 * BUILD: an owned urban province constructs a production building over game
 * time. Cost is paid up front; completion raises the building level and unlocks
 * that unit line. Capturing the province mid-build voids the order.
 */

import { describe, expect, it } from 'vitest';
import { GAME_STATE_VERSION, emptyStockpile, type GameState } from '../../src/game/game-state';
import type { SimContext } from '../../src/game/sim-context';
import type { WorldData } from '../../src/game/world-data';
import {
  BUILDINGS, buildOptions, buildableBuildings, queueBuilding, stepConstruction,
} from '../../src/game/construction';
import { producibleUnits, queueUnit } from '../../src/game/production';
import { cancelProvinceOrder } from '../../src/game/commands/cancel-province-order';
import { PROVINCE_QUEUE_LIMIT } from '../../src/game/province-queue-limit';
import { initialTechnologyLevels } from '../../src/game/technology';

function world(urban = true): WorldData {
  return {
    width: 10_000, height: 5_000,
    provinces: [{ id: 10, center: [100, 100], terrainId: 4, population: 800, coastal: false, urban }],
    countries: [{ id: 1, name: 'A', color: '#fff', capitalProvinceId: 10 }],
    provinceOwner: () => 0, provinceAt: () => 10, terrainClassAt: () => 4,
    connections: new Float32Array(0)
  };
}

function state(): GameState {
  return {
    version: GAME_STATE_VERSION, seed: 1, scenarioId: 'OP-1939-01', mode: 'campaign',
    fogOfWar: false, economyEnabled: false,
    clock: { gameTimeHours: 0, startDate: 'x' }, simulationTick: 0,
    countries: {
      1: { id: 1, name: 'A', color: '#fff', controller: 'player', stockpile: { ...emptyStockpile(), funds: 5000, stone: 5000, metal: 5000 }, income: emptyStockpile(), industryCapacity: 1 },
      2: { id: 2, name: 'B', color: '#000', controller: 'ai', stockpile: emptyStockpile(), income: emptyStockpile(), industryCapacity: 1 },
    },
    provinceOwners: { 10: 1 },
    provinceBuildings: {},
    productionQueues: {}, constructionQueues: {}, rallyPoints: {},
    armies: {}, relations: {},
    battles: {}, battleFronts: {},
    nextArmyId: 1, nextBattleId: 1, nextOrderId: 1, nextEventId: 1,
  };
}

function ctx(s: GameState, urban = true): SimContext {
  return { state: s, graph: {} as never, world: world(urban) };
}

describe('queueBuilding', () => {
  it('deducts the cost up front and enqueues the order', () => {
    const s = state();
    const c = ctx(s);
    const fundsBefore = s.countries[1].stockpile.funds;
    const res = queueBuilding(c, 10, 'barracks', 1);
    expect(res.ok).toBe(true);
    expect(s.countries[1].stockpile.funds).toBe(fundsBefore - BUILDINGS.barracks.cost.funds!);
    expect(s.constructionQueues[10]).toHaveLength(1);
    expect(s.constructionQueues[10][0].ownerCountryId).toBe(1);
  });

  it('allows barracks and ordnance in rural provinces and refuses city-only projects', () => {
    const s = state();
    const c = ctx(s, false);
    for (const id of ['tankPlant', 'shipyard', 'industry', 'missileSite'] as const) {
      expect(queueBuilding(c, 10, id, 1)).toMatchObject({ ok: false, reason: expect.stringMatching(/city/i) });
    }
    expect(queueBuilding(c, 10, 'barracks', 1).ok).toBe(true);
    expect(queueBuilding(c, 10, 'ordnance', 1).ok).toBe(true);
    expect(s.constructionQueues[10].map(order => order.buildingId)).toEqual(['barracks', 'ordnance']);
  });

  it('queues sequential upgrades and stops when the fifth level is already queued', () => {
    const s = state();
    const c = ctx(s);
    Object.assign(s.countries[1].stockpile, { funds: 100_000, stone: 100_000 });
    s.provinceBuildings[10] = { barracks: 3, tankPlant: 0, ordnance: 0, missileSite: 0 };
    expect(queueBuilding(c, 10, 'barracks', 1).ok).toBe(true);
    expect(queueBuilding(c, 10, 'barracks', 1).ok).toBe(true);
    expect(s.constructionQueues[10].map(order => order.targetTier)).toEqual([4, 5]);
    expect(queueBuilding(c, 10, 'barracks', 1)).toMatchObject({ ok: false, reason: 'Maximum level reached.' });
  });

  it('refuses a country that cannot afford it', () => {
    const s = state();
    s.countries[1].stockpile.metal = 0;
    const res = queueBuilding(ctx(s), 10, 'tankPlant', 1); // tankPlant needs metal
    expect(res.ok).toBe(false);
  });

  it('enforces independent eight-order caps before taking payment and reopens slots as orders leave', () => {
    const s = state();
    const c = ctx(s);
    const country = s.countries[1];
    country.technologies = { ...initialTechnologyLevels(), infantry: 2 };
    for (const resource of Object.keys(country.stockpile) as Array<keyof typeof country.stockpile>) {
      country.stockpile[resource] = 200_000;
    }
    s.provinceBuildings[10] = { barracks: 1, tankPlant: 0, ordnance: 0, missileSite: 0 };
    for (const id of ['barracks', 'ordnance'] as const) {
      for (let index = 0; index < 4; index++) expect(queueBuilding(c, 10, id, 1).ok).toBe(true);
    }
    for (let index = 0; index < PROVINCE_QUEUE_LIMIT; index++) expect(queueUnit(c, 10, 'infantry-l2', 1).ok).toBe(true);

    const balance = { ...country.stockpile };
    const nextOrderId = s.nextOrderId;
    expect(queueBuilding(c, 10, 'industry', 1)).toMatchObject({ ok: false, reason: expect.stringMatching(/Construction queue is full/) });
    expect(queueUnit(c, 10, 'infantry-l2', 1)).toMatchObject({ ok: false, reason: expect.stringMatching(/Training queue is full/) });
    expect(country.stockpile).toEqual(balance);
    expect(s.nextOrderId).toBe(nextOrderId);
    expect(s.constructionQueues[10]).toHaveLength(8);
    expect(s.productionQueues[10]).toHaveLength(8);

    stepConstruction(c, BUILDINGS.barracks.tiers[1].work);
    expect(queueBuilding(c, 10, 'industry', 1).ok).toBe(true);
    const activeTraining = s.productionQueues[10][0];
    expect(cancelProvinceOrder(c, { type: 'cancelProvinceOrder', provinceId: 10, countryId: 1,
      queue: 'training', orderId: activeTraining.id }).ok).toBe(true);
    expect(queueUnit(c, 10, 'infantry-l2', 1).ok).toBe(true);
  });
});

describe('stepConstruction', () => {
  it('completes after totalHours and unlocks the unit line', () => {
    const s = state();
    const c = ctx(s);
    queueBuilding(c, 10, 'barracks', 1);
    expect(producibleUnits(c, 10, 1)).not.toContain('infantry'); // no barracks yet

    const total = BUILDINGS.barracks.buildTimeHours;
    stepConstruction(c, total * 0.5);
    expect(s.provinceBuildings[10]?.barracks ?? 0).toBe(0); // not done
    const done = stepConstruction(c, total * 0.5);
    expect(done).toEqual([{ provinceId: 10, buildingId: 'barracks', ownerCountryId: 1 }]);
    expect(s.provinceBuildings[10].barracks).toBe(1);
    expect(s.constructionQueues[10]).toBeUndefined();
    expect(producibleUnits(c, 10, 1)).toContain('infantry'); // unlocked
  });

  it('voids the order when the province is captured mid-build', () => {
    const s = state();
    const c = ctx(s);
    queueBuilding(c, 10, 'barracks', 1);
    s.provinceOwners[10] = 2; // captured
    const done = stepConstruction(c, 999);
    expect(done).toHaveLength(0);
    expect(s.provinceBuildings[10]?.barracks ?? 0).toBe(0);
    expect(s.constructionQueues[10]).toBeUndefined();
  });
});

describe('buildableBuildings', () => {
  it('offers all affordable construction and upgrade options without research', () => {
    const s = state();
    const c = ctx(s);
    expect(buildableBuildings(c, 10, 1).sort()).toEqual(['aircraftFactory', 'barracks', 'fort', 'industry', 'missileSite', 'ordnance', 'recruitmentOffice', 'tankPlant']);
    Object.assign(s.countries[1].stockpile, { funds: 100_000, stone: 100_000, metal: 100_000 });
    s.provinceBuildings[10] = { barracks: 1, tankPlant: 1, ordnance: 1, missileSite: 1 };
    expect(buildableBuildings(c, 10, 1).sort()).toEqual(['aircraftFactory', 'barracks', 'fort', 'industry', 'missileSite', 'ordnance', 'recruitmentOffice', 'tankPlant']);
  });

  it('is empty for a province the country does not own', () => {
    const s = state();
    expect(buildableBuildings(ctx(s), 10, 2)).toEqual([]);
  });
});

describe('buildOptions', () => {
  it('projects every building choice with an authoritative unavailable reason', () => {
    const s = state();
    s.countries[1].stockpile = { ...emptyStockpile(), funds: 0, stone: 0, metal: 0 };
    const opts = buildOptions(ctx(s), 10, 1);
    expect(opts.map((o) => o.id).sort()).toEqual([
      'airbase', 'aircraftFactory', 'barracks', 'fort', 'industry', 'missileSite', 'ordnance', 'recruitmentOffice', 'shipyard', 'tankPlant',
    ]);
    expect(opts.every((o) => !o.affordable)).toBe(true);
    expect(buildableBuildings(ctx(s), 10, 1)).toEqual([]); // none actually startable
  });

  it('offers the next-tier upgrade for a queued building', () => {
    const s = state();
    const c = ctx(s);
    queueBuilding(c, 10, 'barracks', 1);
    expect(buildOptions(c, 10, 1).find((option) => option.id === 'barracks')).toMatchObject({
      targetTier: 2, affordable: true, reason: undefined,
    });
  });

  it('keeps city-only projects visible with an explanation in the rural catalogue', () => {
    const options = buildOptions(ctx(state(), false), 10, 1);
    expect(options.filter(option => !option.reason).map(option => option.id).sort()).toEqual(['airbase', 'barracks', 'fort', 'ordnance', 'recruitmentOffice']);
    expect(options.filter(option => option.reason).every(option => option.reason?.includes('city'))).toBe(true);
  });
});
