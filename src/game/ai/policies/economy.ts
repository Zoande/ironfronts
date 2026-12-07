import type { SimContext } from '../../sim-context';
import { applyCommand } from '../../commands';
import { producibleUnits } from '../../production';
import { BUILDINGS, buildOptions, buildableBuildings } from '../../construction';
import { baseUnitId, unitType } from '../../units/unit-catalog';
import type { BuildingId } from '../../units/unit-types';
import type { WorldProvince } from '../../world-data';
import { wrappedDistance } from '../../geometry';
import { emptyStockpile, type CountryState, type Stockpile, type UpkeepResource } from '../../game-state';
import { INDUSTRY_BONUSES } from '../../economy/industry';
import type { Assessment } from '../assessment';

/** Never let a province sit on more than this many queued units. */
const MAX_QUEUED_UNITS = 2;
/** A city this close to the front builds to fight, not to industrialise. */
const FRONTLINE_RADIUS = 1200;

interface EconomyAiSituation {
  countryId: number;
  cities: ReadonlyArray<{ province: WorldProvince }>;
}

/** Lightweight economic slice of the live AI, shared with long-running
 * balance simulations so those tests do not pay for combat-front assessment. */
export function stepAiEconomy(session: SimContext, countryIds?: readonly number[]): void {
  const selected = countryIds ? new Set(countryIds) : null;
  for (const country of Object.values(session.state.countries)) {
    if (country.controller !== 'ai' || (selected && !selected.has(country.id))) continue;
    const situation: EconomyAiSituation = {
      countryId: country.id,
      cities: session.world.provinces.filter((province) => province.urban
        && session.state.provinceOwners[province.id] === country.id).map((province) => ({ province })),
    };
    developIndustry(session, situation);
    produceUnits(session, situation);
  }
}

export function developIndustry(session: SimContext, { countryId }: Pick<EconomyAiSituation, 'countryId'>): void {
  const country = session.state.countries[countryId];
  if (!country || Object.values(session.state.constructionQueues).some(queue =>
    queue.some(order => order.ownerCountryId === countryId && order.buildingId === 'industry'))) return;
  let best: { provinceId: number; score: number } | undefined;
  for (const province of session.world.provinces) {
    if (!province.urban || session.state.provinceOwners[province.id] !== countryId
      || session.state.constructionQueues[province.id]?.length) continue;
    const economy = session.state.provinceEconomies?.[province.id];
    const resource = economy?.resource;
    const option = buildOptions(session, province.id, countryId).find(entry => entry.id === 'industry');
    if (!economy || !resource || !option?.affordable) continue;
    const recipe = BUILDINGS.industry.tiers[option.targetTier - 1];
    if (Object.entries(recipe.cost).some(([key, cost]) => country.stockpile[key as keyof Stockpile] < (cost ?? 0) * 2)) continue;
    const previous = INDUSTRY_BONUSES[option.targetTier - 1];
    const next = INDUSTRY_BONUSES[option.targetTier];
    const headroom = country.income[resource] - (country.upkeep?.[resource] ?? 0);
    const urgency = headroom <= 0 ? 4 : 1 + 10 / (10 + headroom);
    const gain = (next.resource - previous.resource) * economy.baseProduction[resource] * urgency
      + (next.funds - previous.funds) * economy.baseProduction.funds;
    const originalOwner = session.world.provinceOwner(province.id);
    const score = gain * (originalOwner && originalOwner !== countryId ? 0.5 : 1)
      / (recipe.work + (recipe.cost.funds ?? 0) / 100);
    if (!best || score > best.score) best = { provinceId: province.id, score };
  }
  if (best) applyCommand(session, { type: 'build', countryId, provinceId: best.provinceId, buildingId: 'industry' });
}

/** Keep the intentionally easy AI at one order per pass; spread work and budget queued upkeep. */
export function produceUnits(session: SimContext, situation: EconomyAiSituation): void {
  const country = session.state.countries[situation.countryId];
  if (!country) return;
  const projected: CountryState = { ...country, upkeep: { ...(country.upkeep ?? emptyStockpile()) } };
  for (const order of Object.values(session.state.productionQueues).flat()) {
    if (order.ownerCountryId !== situation.countryId) continue;
    const upkeep = unitType(order.unitTypeId).upkeep;
    for (const resource of ['funds', 'food', 'metal', 'oil'] as const) projected.upkeep![resource] += upkeep[`${resource}PerHour`] ?? 0;
  }
  const cities = [...situation.cities].sort((a, b) => (session.state.productionQueues[a.province.id]?.length ?? 0)
    - (session.state.productionQueues[b.province.id]?.length ?? 0));
  for (const city of cities) {
    const provinceId = city.province.id;
    if ((session.state.productionQueues[provinceId]?.length ?? 0) >= MAX_QUEUED_UNITS) continue;
    const options = producibleUnits(session, provinceId, situation.countryId);
    const pick = chooseUnit(projected, options);
    if (!pick) continue;
    const done = applyCommand(session, {
      type: 'produce', countryId: situation.countryId, provinceId, unitTypeId: pick,
    }).ok;
    if (done) return;
  }
}

/**
 * Cheap infantry is the staple; armour only once the metal really covers it.
 *
 * Funds/food thresholds sit at roughly 1.5-2x the unit's actual cost (see
 * unit-catalog.ts) — enough headroom that a passing gate always affords the
 * unit outright, without starving the AI the way a leftover 3-4x buffer sized
 * for the old, much cheaper costs would against the current, slower economy.
 * Metal/oil/manpower gates are untouched: those costs did not change.
 */
function chooseUnit(
  country: CountryState,
  options: readonly string[],
): string | null {
  const stockpile = country.stockpile;
  const option = (family: string): string | undefined => options.find((id) => baseUnitId(id) === family
    && Object.entries(unitType(id).buildCost).every(([resource, amount]) =>
      stockpile[resource as keyof typeof stockpile] >= (amount ?? 0)));
  const sustainable = (unitId: string): boolean => {
    const upkeep = unitType(unitId).upkeep;
    return (['funds', 'food', 'metal', 'oil'] as UpkeepResource[]).every((resource) => {
      const projectedDemand = (country.upkeep?.[resource] ?? 0) + (upkeep[`${resource}PerHour` as keyof typeof upkeep] ?? 0);
      const deficit = projectedDemand - (country.income[resource] ?? 0);
      const afterPurchase = country.stockpile[resource] - (unitType(unitId).buildCost[resource] ?? 0);
      return deficit <= 0 || afterPurchase / deficit >= 72;
    });
  };
  const heavyTank = option('heavy-tank');
  const mediumTank = option('medium-tank');
  const lightTank = option('light-tank');
  const artillery = option('artillery');
  const infantry = option('infantry');
  if (heavyTank && stockpile.funds > 5_400 && stockpile.food > 900
    && Object.entries(unitType(heavyTank).buildCost).every(([resource, amount]) =>
      stockpile[resource as keyof typeof stockpile] >= (amount ?? 0) * 1.5)
    && sustainable(heavyTank)) return heavyTank;
  if (mediumTank
    && stockpile.metal > 400 && stockpile.oil > 200
    && stockpile.funds > 3_600 && stockpile.food > 675 && sustainable(mediumTank)) return mediumTank;
  if (lightTank
    && stockpile.metal > 220 && stockpile.oil > 120
    && stockpile.funds > 2_000 && stockpile.food > 450 && sustainable(lightTank)) return lightTank;
  if (artillery
    && stockpile.metal > 200 && stockpile.funds > 220 && sustainable(artillery)) return artillery;
  if (infantry
    && stockpile.manpower > 120 && stockpile.funds > 400 && stockpile.food > 150 && sustainable(infantry)) return infantry;
  return null;
}

/** 5. Frontline cities build to fight; rear cities industrialise. */
export function buildMilitaryFacilities(session: SimContext, situation: Assessment): void {
  for (const city of situation.cities) {
    const provinceId = city.province.id;
    if ((session.state.constructionQueues[provinceId]?.length ?? 0) >= 1) continue;
    const options = buildableBuildings(session, provinceId, situation.countryId);
    if (options.length === 0) continue;
    const frontline = city.threatStrength > 0 || (situation.frontTarget !== null
      && wrappedDistance(
        city.province.center[0], city.province.center[1],
        situation.frontTarget.center[0], situation.frontTarget.center[1], session.world.width,
      ) < FRONTLINE_RADIUS);
    const order: BuildingId[] = frontline
      ? ['barracks', 'ordnance', 'tankPlant', 'missileSite']
      : ['tankPlant', 'ordnance', 'barracks', 'missileSite'];
    const pick = order.find((id) => options.includes(id));
    if (!pick) continue;
    const done = applyCommand(session, {
      type: 'build', countryId: situation.countryId, provinceId, buildingId: pick,
    }).ok;
    if (done) return;
  }
}
