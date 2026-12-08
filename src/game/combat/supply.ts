/**
 * Supply: paid upkeep supports a connected reserve; unsupported reserves fade gradually.
 * Low reserves apply the same tiered penalty to combat and field operations.
 */
import type { SimContext } from '../sim-context';
import type { CountryState, UpkeepResource } from '../game-state';
import type { ArmyStack } from '../units/army';
import { ensureArmyRuntimeState, stackUnitCount, SUPPLY_CAPACITY_PER_UNIT } from '../units/army';
import { unitType } from '../units/unit-catalog';
import { nearestNode } from '../movement/graph';
import { UPKEEP_RESOURCES, supplyPaidCoverage } from '../economy/shortages';
import { operationalAirbase } from '../air/bases';
import { isAirborne } from '../air/state';

/** An entirely unsupported connected reserve runs down over one resource day. */
export const UNSUPPORTED_RESERVE_HOURS = 24;

/** Capacity per unit and local graph search radius for a supply route. */
export { SUPPLY_CAPACITY_PER_UNIT } from '../units/army';
/** Compatibility radius for callers that use it as a local-world probe limit. */
export const SUPPLY_RANGE = 1800;
export interface ArmySupplyPlan {
  readonly capacity: number;
  readonly upkeepPerHour: number;
}

export function armySupplyPlan(army: ArmyStack): ArmySupplyPlan {
  let upkeepPerHour = 0;
  for (const group of army.units) {
    const unit = unitType(group.typeId);
    upkeepPerHour += group.count * ((unit.upkeep.fundsPerHour ?? 0)
      + (unit.upkeep.foodPerHour ?? 0) + (unit.upkeep.metalPerHour ?? 0)
      + (unit.upkeep.oilPerHour ?? 0) * (isAirborne(army) ? 2 : 1));
  }
  const capacity = army.units.reduce((total, group) => total + group.count * SUPPLY_CAPACITY_PER_UNIT, 0);
  return { capacity, upkeepPerHour };
}

export function supplyFraction(army: ArmyStack): number {
  const capacity = stackUnitCount(army) * SUPPLY_CAPACITY_PER_UNIT;
  return capacity > 0 ? Math.max(0, Math.min(1, (army.supply ?? capacity) / capacity)) : 1;
}

/** One multiplier for every army activity affected by low supply. */
export function supplyEffectiveness(army: ArmyStack): number {
  const fraction = supplyFraction(army);
  if (fraction >= 0.75) return 1;
  if (fraction >= 0.5) return 0.9;
  if (fraction >= 0.25) return 0.75;
  if (fraction > 0) return 0.6;
  return 0.4;
}

/** Only resources this formation uses can be its supply shortfalls. */
export function supplyShortfalls(country: CountryState | undefined, army: ArmyStack): UpkeepResource[] {
  if (!country) return [];
  const coverage = supplyPaidCoverage(country);
  return UPKEEP_RESOURCES.filter(resource => (coverage?.[resource] ?? 1) < 1
    && army.units.some(group => group.count > 0 && (unitType(group.typeId).upkeep[`${resource}PerHour`] ?? 0) > 0));
}

/** Weight only the resources this force consumes; unrelated shortages do not hurt it. */
export function supplyRefillMultiplier(
  country: CountryState | undefined, army?: ArmyStack, coverage = supplyPaidCoverage(country),
): number {
  if (!coverage) return 1;
  let required = 0;
  let supported = 0;
  for (const resource of UPKEEP_RESOURCES) {
    const demand = army ? army.units.reduce((total, group) => total + group.count
      * (unitType(group.typeId).upkeep[`${resource}PerHour`] ?? 0)
      * (resource === 'oil' && isAirborne(army) ? 2 : 1), 0) : country?.upkeep?.[resource] ?? 0;
    required += demand;
    supported += demand * Math.max(0, Math.min(1, coverage[resource]));
  }
  return required > 0 ? supported / required : 1;
}

function connectedToSupply(ctx: SimContext, army: ArmyStack): boolean {
  if (army.air && army.air.mode !== 'truck') {
    return Boolean(operationalAirbase(ctx, army.ownerCountryId, army.air.homeProvinceId));
  }
  const owner = army.ownerCountryId;
  const capital = ctx.world.countries.find((country) => country.id === owner)?.capitalProvinceId;
  if (capital === undefined) return false;
  const sourceNode = nearestNode(ctx.graph, army.x, army.z, SUPPLY_RANGE,
    army.graphNodeId >= 0 ? ctx.graph.component[army.graphNodeId] ?? -1 : -1);
  if (sourceNode < 0) return false;
  const targets = new Set<number>();
  if (ctx.state.provinceOwners[capital] === owner) targets.add(capital);
  for (const province of ctx.world.provinces) {
    if (province.coastal && ctx.state.provinceOwners[province.id] === owner) targets.add(province.id);
  }
  if (!targets.size) return false;
  const sourceProvince = ctx.world.provinceAt(ctx.graph.nodeX[sourceNode], ctx.graph.nodeZ[sourceNode]);
  const sourceForeign = sourceProvince >= 0 && ctx.state.provinceOwners[sourceProvince] !== owner ? 1 : 0;
  const queue: Array<[number, number]> = [[sourceNode, sourceForeign]];
  const visited = new Set<string>();
  while (queue.length) {
    const [node, foreign] = queue.shift()!;
    const key = `${node}:${foreign}`;
    if (visited.has(key)) continue;
    visited.add(key);
    const province = ctx.world.provinceAt(ctx.graph.nodeX[node], ctx.graph.nodeZ[node]);
    if (targets.has(province)) return true;
    for (const next of ctx.graph.adjacency[node] ?? []) {
      const nextProvince = ctx.world.provinceAt(ctx.graph.nodeX[next], ctx.graph.nodeZ[next]);
      const crossedForeign = nextProvince >= 0 && ctx.state.provinceOwners[nextProvince] !== owner ? 1 : 0;
      const nextForeign = Math.min(2, foreign + (nextProvince !== province ? crossedForeign : 0));
      if (nextForeign <= 1) queue.push([next, nextForeign]);
    }
  }
  return false;
}

export function stepSupply(ctx: SimContext, dtHours = 0): void {
  const elapsed = Math.max(0, dtHours);
  const funding = new Map(Object.values(ctx.state.countries).map(country => [country.id, {
    coverage: supplyPaidCoverage(country),
    // Older snapshots can have a pending cadence but no recorded payments.
    // Never credit the newly recorded funding across that unknown older time.
    hours: country.supplyPayment ? Math.min(elapsed, country.supplyPayment.hours) : elapsed,
  }]));
  for (const army of Object.values(ctx.state.armies)) {
    ensureArmyRuntimeState(army);
    const plan = armySupplyPlan(army);
    army.supplyCapacity = plan.capacity;
    const connected = connectedToSupply(ctx, army);
    army.inSupply = connected;
    const current = Math.max(0, Math.min(plan.capacity, army.supply ?? plan.capacity));
    const payment = funding.get(army.ownerCountryId);
    const coverage = ctx.state.economyEnabled
      ? supplyRefillMultiplier(ctx.state.countries[army.ownerCountryId], army, payment?.coverage) : 1;
    const fundedHours = ctx.state.economyEnabled ? payment?.hours ?? elapsed : elapsed;
    const supportedReserve = plan.capacity * coverage;
    army.supply = !connected ? Math.max(0, current - plan.upkeepPerHour * elapsed)
      : current > supportedReserve
        ? Math.max(supportedReserve, current - plan.capacity / UNSUPPORTED_RESERVE_HOURS * (1 - coverage) * fundedHours)
        : Math.min(supportedReserve, current + plan.capacity * coverage * fundedHours);
  }
  // All formations share the same interval. Consume it only after every army,
  // and never during a zero-time connectivity/derived-state refresh.
  if (elapsed > 0 && ctx.state.economyEnabled) {
    for (const country of Object.values(ctx.state.countries)) {
      if (!country.supplyPayment) continue;
      country.supplyCoverage = funding.get(country.id)?.coverage;
      delete country.supplyPayment;
    }
  }
}
