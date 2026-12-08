import { provinceHourlyOutput, type GameState, type WorldData } from '@ironfronts/game-core';
import type { PlayerProjection } from '@ironfronts/protocol';
import { assessDiplomacy } from '../../../src/game/diplomacy/assessment';
import { projectTerritory } from './territorial-profile';
import { projectNationalPowers } from './national-power';

/** Explicitly scoped to one synchronous publication. The authoritative state
 * mutates in place, including between commands at the same simulation tick,
 * so a state/tick-keyed cache would serve stale ownership or private intel. */
export interface ProjectionBatch {
  sampledAtEpochMs: number;
  shared?: ProjectionContext;
}

export interface ProjectionContext {
  readonly state: GameState;
  readonly world: WorldData;
  ownedByCountry: ReadonlyMap<number, WorldData['provinces']>;
  diplomacy: ReturnType<typeof assessDiplomacy>;
  countries: PlayerProjection['countries'];
  campaignProfile: PlayerProjection['campaignProfile'];
  provinceOwners: PlayerProjection['provinceOwners'];
  provinceEconomies: NonNullable<PlayerProjection['provinceEconomies']>;
  provinceBuildingCounts: NonNullable<PlayerProjection['provinceBuildingCounts']>;
}

export function createProjectionContext(state: GameState, world: WorldData): ProjectionContext {
  const ownedByCountry = new Map<number, WorldData['provinces'][number][]>();
  const provinceBuildingCounts: NonNullable<PlayerProjection['provinceBuildingCounts']> = {};
  for (const province of world.provinces) {
    const owner = state.provinceOwners[province.id];
    const owned = ownedByCountry.get(owner) ?? [];
    owned.push(province);
    ownedByCountry.set(owner, owned);
    const count = Object.values(state.provinceBuildings[province.id] ?? {}).filter(level => level > 0).length;
    if (count) provinceBuildingCounts[province.id] = count;
  }
  const territory = projectTerritory(state, world);
  const powers = projectNationalPowers(state, ownedByCountry);
  // Only public, detached data is shared between viewers. Viewer-specific
  // armies, orders, stockpiles and precise province intel are projected below.
  const countries: PlayerProjection['countries'] = structuredClone(Object.fromEntries(
    Object.values(state.countries).map(country => [country.id, {
      id: country.id, name: country.name, color: country.color, controller: country.controller,
      territory: territory.countries.get(country.id), power: powers.get(country.id),
      combatRecord: state.combatRecords?.countries[country.id] ?? { kills: 0, deaths: 0 },
    }]),
  ));
  const provinceEconomies = Object.fromEntries(Object.entries(state.provinceEconomies ?? {}).flatMap(([id, economy]) => {
    if (!economy.resource) return [];
    const output = provinceHourlyOutput(state, world, Number(id));
    return [[id, { resource: economy.resource, funds: output.funds * 24,
      manpower: output.manpower * 24, amount: output[economy.resource] * 24 }]];
  }));
  return {
    state, world, ownedByCountry, diplomacy: assessDiplomacy(state, world), countries,
    campaignProfile: { landProvinces: territory.landProvinces, rankedCountries: territory.rankedCountries,
      combatStartedAtTick: state.combatRecords?.startedAtTick },
    provinceOwners: { ...state.provinceOwners }, provinceEconomies, provinceBuildingCounts,
  };
}
