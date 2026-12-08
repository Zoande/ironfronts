import { UNIT_TYPES, type GameState, type WorldData } from '@ironfronts/game-core';
import type { CountryPower } from '@ironfronts/protocol';

const PROVINCE_POINTS = 400;
const CITY_POINTS = 800;
// Opening armies carry roughly twice the weight of the territory they defend.
const unitStrength = new Map(UNIT_TYPES.map(unit => {
  const firepower = [...Object.values(unit.attack), ...Object.values(unit.defense)]
    .reduce((sum, damage) => sum + damage, 0);
  return [unit.id, { maxHp: unit.maxHp, fullStrength: 10 * unit.maxHp + 2.5 * firepower }];
}));

export function projectNationalPower(
  state: GameState, countryId: number, provinces: WorldData['provinces'],
): CountryPower {
  let troopStrength = 0;
  for (const army of Object.values(state.armies)) {
    if (army.ownerCountryId !== countryId) continue;
    // Transport hulls are temporary. Cargo HP already reflects damage at sea.
    for (const group of army.units) {
      const rating = unitStrength.get(group.typeId);
      if (rating) troopStrength += Math.min(group.count, group.hp / rating.maxHp) * rating.fullStrength;
    }
  }
  return powerFor(state, countryId, provinces, troopStrength);
}

/** Aggregate each formation once for a publication, rather than scanning the
 * entire army table for every country and every connected viewer. */
export function projectNationalPowers(
  state: GameState, provincesByCountry: ReadonlyMap<number, WorldData['provinces']>,
): Map<number, CountryPower> {
  const strengths = new Map<number, number>();
  for (const army of Object.values(state.armies)) {
    let strength = strengths.get(army.ownerCountryId) ?? 0;
    for (const group of army.units) {
      const rating = unitStrength.get(group.typeId);
      if (rating) strength += Math.min(group.count, group.hp / rating.maxHp) * rating.fullStrength;
    }
    strengths.set(army.ownerCountryId, strength);
  }
  return new Map(Object.values(state.countries).map(country => [country.id,
    powerFor(state, country.id, provincesByCountry.get(country.id) ?? [], strengths.get(country.id) ?? 0),
  ]));
}

function powerFor(
  state: GameState, countryId: number, provinces: WorldData['provinces'], troopStrength: number,
): CountryPower {
  const military = Math.round(troopStrength);
  const territory = provinces.reduce((sum, province) => sum + PROVINCE_POINTS + (province.urban ? CITY_POINTS : 0), 0);
  const { funds, manpower, food, stone, metal, oil } = state.countries[countryId].income;
  const economy = Math.round(0.4 * funds + 0.7 * (manpower + food + stone + metal + oil));
  return { total: military + territory + economy, military, territory, economy };
}
