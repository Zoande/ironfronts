import { describe, expect, it } from 'vitest';
import type { WorldData } from '../../src/game/world-data';
import type { GameState } from '../../src/game/game-state';
import { emptyStockpile, GAME_STATE_VERSION } from '../../src/game/game-state';
import { recomputeIncome } from '../../src/game/economy';
import { INITIAL_GAME_EPOCH_MS } from '../../src/game/time';

function world(originalOwnerOf: Record<number, number>): WorldData {
  return {
    width: 1000, height: 1000,
    provinces: [
      { id: 1, center: [0, 0], terrainId: 0, population: 100_000, coastal: false, urban: false },
      { id: 2, center: [10, 10], terrainId: 0, population: 100_000, coastal: false, urban: false },
    ],
    countries: [],
    provinceOwner: (id: number) => originalOwnerOf[id] ?? 0,
    provinceAt: () => -1,
    terrainClassAt: () => 0,
    connections: new Float32Array(0),
  } as unknown as WorldData;
}

function state(owners: Record<number, number>): GameState {
  const economy = (funds: number) => ({
    resource: 'stone' as const,
    baseProduction: { ...emptyStockpile(), funds, manpower: 4, stone: 8 },
    productionCapacity: 1, constructionCapacity: 1,
  });
  return {
    version: GAME_STATE_VERSION, seed: 1, scenarioId: 'x', mode: 'campaign',
    fogOfWar: false, economyEnabled: true,
    clock: { gameTimeHours: 0, startDate: '1 Sep 1939', initialEpochMs: INITIAL_GAME_EPOCH_MS, generation: 0 },
    simulationTick: 0,
    countries: {
      1: { id: 1, name: 'A', color: '#fff', controller: 'player', stockpile: emptyStockpile(), income: emptyStockpile(), industryCapacity: 1 },
    },
    provinceOwners: owners,
    provinceBuildings: {}, productionQueues: {}, constructionQueues: {}, rallyPoints: {},
    armies: {}, provinceEconomies: { 1: economy(10), 2: economy(10) },
    relations: {}, battles: {}, battleFronts: {},
    nextArmyId: 1, nextBattleId: 1, nextFrontId: 1, nextOrderId: 1, nextEventId: 1,
  } as unknown as GameState;
}

describe('occupied territory produces less', () => {
  it('a province still held by its original owner earns full income', () => {
    const w = world({ 1: 1 });
    const s = state({ 1: 1 });
    recomputeIncome(s, w);
    expect(s.countries[1].income).toMatchObject({ funds: 10, manpower: 2.4, stone: 8 });

    const wOccupied = world({ 1: 2 }); // originally country 2's, now held by 1
    const sOccupied = state({ 1: 1 });
    recomputeIncome(sOccupied, wOccupied);
    expect(sOccupied.countries[1].income).toMatchObject({ funds: 5, manpower: 0.6, stone: 4 });
  });

  it('claiming previously-unowned ground is not treated as occupation', () => {
    const w = world({ 1: 0 }); // started unowned
    const claimed = state({ 1: 1 });
    recomputeIncome(claimed, w);

    const wCore = world({ 1: 1 });
    const core = state({ 1: 1 });
    recomputeIncome(core, wCore);
    expect(claimed.countries[1].income.funds).toBe(core.countries[1].income.funds);
  });

  it('applies Industry bonuses before occupation and leaves manpower at its occupation rate', () => {
    const w = world({ 1: 2 });
    const s = state({ 1: 1 });
    s.provinceBuildings[1] = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0, industry: 1 };
    recomputeIncome(s, w);
    expect(s.countries[1].income).toMatchObject({ funds: 6.5, manpower: 0.6, stone: 4.8 });
    s.provinceBuildings[1].industry = 5;
    recomputeIncome(s, w);
    expect(s.countries[1].income).toMatchObject({ funds: 30, manpower: 0.6, stone: 24 });
  });

  it('scales existing manpower unevenly distributed across provinces by the same 40% cut', () => {
    const w = world({ 1: 1, 2: 1 });
    const s = state({ 1: 1, 2: 1 });
    s.provinceEconomies![2].baseProduction.manpower = 12;

    recomputeIncome(s, w);

    expect(s.countries[1].income.manpower).toBeCloseTo(9.6);
    expect(s.provinceEconomies![1].baseProduction.manpower).toBe(4);
    expect(s.provinceEconomies![2].baseProduction.manpower).toBe(12);
  });

  it.each([[1, 2], [2, 3], [3, 4], [4, 5], [5, 8]])('multiplies local manpower at Recruitment Office level %i by %i', (level, multiplier) => {
    const w = world({ 1: 1, 2: 2 });
    const s = state({ 1: 1, 2: 1 });
    const empty = { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0 };
    s.provinceBuildings = { 1: { ...empty, recruitmentOffice: level }, 2: { ...empty, recruitmentOffice: level } };

    recomputeIncome(s, w);

    expect(s.countries[1].income.manpower).toBeCloseTo((2.4 + 0.6) * multiplier);
    expect(s.countries[1].income).toMatchObject({ funds: 15, stone: 12 });
  });
});
