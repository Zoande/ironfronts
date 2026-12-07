import { emptyStockpile, type GameState, type PhysicalResource, type ProvinceEconomy, type Stockpile } from '../game-state';
import type { WorldData, WorldProvince } from '../world-data';
import { deterministicResourceNoise, generateResourcePotential } from './resource-generation';
import { PHYSICAL_RESOURCES } from './resources';
import { INDUSTRY_BONUSES } from './industry';
import { computeUpkeep } from './shortages';
import { RECRUITMENT_MANPOWER_MULTIPLIERS } from '../building-effects';

const OPENING_OUTPUT_FLOOR: Readonly<Record<PhysicalResource, number>> = {
  food: 12, stone: 14, metal: 10, oil: 8,
};
const BASE_MANPOWER_OUTPUT_MULTIPLIER = 0.6;

/** Match each country's production to its geography, with one site per resource
 * where it has enough provinces. Opening floors are baked into the map once. */
export function seedProvinceOutput(state: GameState, world: WorldData): void {
  const geography = generateResourcePotential(world, state.seed);
  const upkeep = computeUpkeep(state);
  const countries = new Map<number, WorldProvince[]>();
  const economies: Record<number, ProvinceEconomy> = {};
  for (const province of world.provinces) {
    const owner = world.provinceOwner(province.id);
    if (!countries.has(owner)) countries.set(owner, []);
    countries.get(owner)!.push(province);
  }
  for (const [owner, provinces] of countries) {
    const slots = provinces.flatMap(province => PHYSICAL_RESOURCES.map(resource => ({
      province, resource,
      score: geography[province.id][resource] * 2 + deterministicResourceNoise(state.seed, province.id, resource) * 2,
    }))).sort((a, b) => b.score - a.score || a.province.id - b.province.id);
    const demand = upkeep.get(owner);
    const producers = new Map<PhysicalResource, ProvinceEconomy>();
    const totals = emptyStockpile();
    const assign = ({ province, resource, score }: typeof slots[number]): void => {
      const base = emptyStockpile();
      const population = Math.sqrt(Math.max(0, province.population) / 100_000);
      base.funds = 8 + population * 7 + (province.urban ? 12 : 0);
      base.manpower = 2 + population * 2;
      base[resource] = 5 + 65 * Math.pow(Math.max(0, score + 0.2) / 2.4, 1.4);
      const economy = {
        resource, baseProduction: base,
        productionCapacity: 1, constructionCapacity: 1,
      };
      economies[province.id] = economy;
      if (!producers.has(resource)) producers.set(resource, economy);
      for (const key of Object.keys(totals) as (keyof Stockpile)[]) totals[key] += base[key];
    };
    // Tiny nations have fewer sites than resources. Cover their opening garrison
    // requirements first, then let geography choose the rest of their output.
    if (provinces.length < PHYSICAL_RESOURCES.length) {
      for (const resource of PHYSICAL_RESOURCES) {
        if (!(demand?.[resource] ?? 0)) continue;
        const slot = slots.find(candidate => candidate.resource === resource && !economies[candidate.province.id]);
        if (slot) assign(slot);
      }
    }
    for (const slot of slots) {
      if (!economies[slot.province.id] && !producers.has(slot.resource)) assign(slot);
    }
    for (const slot of slots) {
      if (!economies[slot.province.id]) assign(slot);
    }
    for (const [resource, producer] of producers) {
      const floor = Math.max(OPENING_OUTPUT_FLOOR[resource], (demand?.[resource] ?? 0) * 2 + 5);
      producer.baseProduction[resource] += Math.max(0, floor - totals[resource]);
    }
    const bestSite = slots.find(({ province, resource }) => economies[province.id].resource === resource)!;
    economies[bestSite.province.id].baseProduction[bestSite.resource] += 8 + Math.sqrt(provinces.length) * 2;
    const capital = provinces.reduce((largest, province) => province.population > largest.population ? province : largest);
    economies[capital.id].baseProduction.funds += Math.max(0, (demand?.funds ?? 0) * 2 + 15 - totals.funds);
  }
  state.provinceEconomies = economies;
}

export function provinceHourlyOutput(state: GameState, world: WorldData, provinceId: number): Stockpile {
  const output = emptyStockpile();
  const economy = state.provinceEconomies?.[provinceId];
  if (!economy?.resource) return output;
  const owner = state.provinceOwners[provinceId];
  const originalOwner = world.provinceOwner(provinceId);
  const occupied = originalOwner !== 0 && originalOwner !== owner;
  const buildings = state.provinceBuildings[provinceId];
  const bonus = INDUSTRY_BONUSES[buildings?.industry ?? 0] ?? INDUSTRY_BONUSES[0];
  const recruitment = RECRUITMENT_MANPOWER_MULTIPLIERS[buildings?.recruitmentOffice ?? 0] ?? 1;
  const economicFactor = occupied ? 0.5 : 1;
  output.funds = economy.baseProduction.funds * (1 + bonus.funds / 100) * economicFactor;
  output.manpower = economy.baseProduction.manpower * BASE_MANPOWER_OUTPUT_MULTIPLIER * recruitment * (occupied ? 0.25 : 1);
  output[economy.resource] = economy.baseProduction[economy.resource] * (1 + bonus.resource / 100) * economicFactor;
  return output;
}
