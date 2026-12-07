import type { SimContext } from '../sim-context';
import type { ArmyStack } from '../units/army';
import { groupMaxHp, stackUnitCount } from '../units/army';
import { unitType } from '../units/unit-catalog';
import { wrappedDistance } from '../geometry';
import { nearestRoadPosition } from '../movement/graph';
import { hashString, mulberry32 } from '../rng';
import { removeArmyFromAllFronts } from '../combat/fronts';
import type { CombatEvent } from '../combat/events';
import { issueMoveOrder } from '../movement/orders';
import { operationalAirbase } from './bases';
import { aircraftRadius } from './operations';
import { placeAircraftTruck } from './trucks';
import { AIRBASE_ROAD_ACCESS } from './bases';

const MAX_WATER_CRASH_DISTANCE = 85;
const MAX_LAND_CRASH_DISTANCE = 140;

function nearbyOwnedBases(ctx: SimContext, wing: ArmyStack, range = Infinity) {
  return Object.keys(ctx.state.provinceBuildings)
    .flatMap(id => operationalAirbase(ctx, wing.ownerCountryId, Number(id)) ?? [])
    .map(base => ({ base, distance: wrappedDistance(wing.x, wing.z, base.center[0], base.center[1], ctx.world.width) }))
    .filter(({ distance }) => distance <= range)
    .sort((a, b) => a.distance - b.distance || a.base.id - b.base.id);
}

function escapeByRoad(ctx: SimContext, wing: ArmyStack): void {
  if (wing.status === 'engaged') return;
  const nearest = ctx.world.provinces.filter(province => ctx.state.provinceOwners[province.id] === wing.ownerCountryId)
    .sort((a, b) => wrappedDistance(wing.x, wing.z, a.center[0], a.center[1], ctx.world.width)
      - wrappedDistance(wing.x, wing.z, b.center[0], b.center[1], ctx.world.width));
  const goals = new Set([...nearbyOwnedBases(ctx, wing).slice(0, 3).map(({ base }) => base), ...nearest.slice(0, 4)]);
  for (const goal of goals) {
    if (issueMoveOrder(ctx, wing.id, goal.center[0], goal.center[1]).ok) return;
  }
}

function emergencyEvent(wing: ArmyStack, action: 'diverted' | 'crashed' | 'evacuated' | 'lost'): CombatEvent {
  return { kind: 'airEmergency', action, armyId: wing.id, x: wing.x, z: wing.z,
    attacker: wing.ownerCountryId, defender: wing.ownerCountryId };
}

function crash(ctx: SimContext, wing: ArmyStack): CombatEvent {
  const overWater = ctx.world.provinceAt(wing.x, wing.z) < 0;
  const road = nearestRoadPosition(ctx.graph, wing.x, wing.z,
    overWater ? MAX_WATER_CRASH_DISTANCE : MAX_LAND_CRASH_DISTANCE, -1,
    (x, z) => ctx.world.provinceAt(x, z) >= 0);
  const roll = mulberry32(ctx.state.seed ^ hashString(`${wing.id}:${ctx.state.simulationTick}:${wing.air?.homeProvinceId ?? -1}`));
  const loss = 0.3 + 0.5 * roll();
  for (const group of wing.units) {
    group.hp = Math.max(0, group.hp - groupMaxHp(group) * loss);
    group.count = Math.min(group.count, Math.ceil(group.hp / unitType(group.typeId).maxHp));
  }
  wing.units = wing.units.filter(group => group.count > 0);
  if (!road || !stackUnitCount(wing)) {
    removeArmyFromAllFronts(ctx, wing.id);
    delete ctx.state.armies[wing.id];
    return emergencyEvent(wing, 'lost');
  }
  placeAircraftTruck(ctx, wing, road);
  wing.air!.lastError = 'Emergency landing. Surviving aircraft are now in trucks.';
  return emergencyEvent(wing, 'crashed');
}

export function reconcileAirbases(ctx: SimContext): CombatEvent[] {
  const events: CombatEvent[] = [];
  for (const wing of Object.values(ctx.state.armies)) {
    const air = wing.air;
    if (!air || air.mode === 'truck') continue;
    if (air.mission?.kind === 'divert' && operationalAirbase(ctx, wing.ownerCountryId, air.mission.provinceId)) continue;
    if (operationalAirbase(ctx, wing.ownerCountryId, air.homeProvinceId)) {
      if (air.mission?.kind === 'divert' && air.homeProvinceId !== undefined) air.mission = { kind: 'return', provinceId: air.homeProvinceId };
      continue;
    }
    if (air.mode === 'airborne') {
      const diversion = nearbyOwnedBases(ctx, wing, aircraftRadius(wing))[0]?.base;
      if (!diversion) { events.push(crash(ctx, wing)); continue; }
      air.mission = { kind: 'divert', provinceId: diversion.id };
      air.groundOrder = undefined;
      air.queued = undefined;
      air.lastError = 'Home airbase lost. Diverting to another airbase.';
      events.push(emergencyEvent(wing, 'diverted'));
      continue;
    }
    const road = nearestRoadPosition(ctx.graph, wing.x, wing.z, AIRBASE_ROAD_ACCESS, -1,
      (x, z) => ctx.world.provinceAt(x, z) >= 0);
    const engaged = Boolean(wing.battleFrontIds?.length);
    wing.upgrade = null;
    if (road) {
      placeAircraftTruck(ctx, wing, road);
      if (engaged) wing.status = 'engaged';
      escapeByRoad(ctx, wing);
    } else {
      wing.air = { mode: 'truck', stranded: true };
      wing.status = engaged ? 'engaged' : 'idle';
    }
    wing.air!.lastError = 'Airbase lost. Grounded aircraft have been loaded onto trucks.';
    events.push(emergencyEvent(wing, 'evacuated'));
  }
  return events;
}
