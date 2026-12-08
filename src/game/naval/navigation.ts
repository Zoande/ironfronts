/** Native fleets never enter a land road or become a transport manifestation. */
import type { SimContext } from '../sim-context';
import type { WorldData } from '../world-data';
import type { ArmyStack, MoveOrder } from '../units/army';
import { fleetBaseSpeed, transportStatsForGroup } from './transport';
import { unitType } from '../units/unit-catalog';
import { wrappedDeltaX, wrappedDistance, wrapX } from '../geometry';
import { supplyEffectiveness } from '../combat/supply';
import { GAME_PACE } from '../pacing';
import { areHostile, hasPassage } from '../diplomacy/treaty-effects';
import { canAiEnterProvince } from '../ai/invasion-policy';
import { isAirborne } from '../air/state';
import { computeArmyVisibility } from '../visibility';
import type { CommandResult } from '../commands/types';
import { isWater, waterRoute } from './water-routing';
import { navalCamouflagedContact } from '../combat/contact';
import type { SpatialIndex } from '../spatial-index';

export { clearWaterSegment, isWater, waterRoute } from './water-routing';
type Point = { x: number; z: number };
const launchCache = new WeakMap<WorldData, Map<number, Point | null>>();

/** A nearby navigable launch belonging to this particular coastal province. Cached per immutable map. */
export function navalLaunchPoint(world: WorldData, provinceId: number): Point | null {
  let cache = launchCache.get(world); if (!cache) { cache = new Map(); launchCache.set(world, cache); }
  if (cache.has(provinceId)) return cache.get(provinceId)!;
  const province = world.provinces.find((p) => p.id === provinceId);
  let found: Point | null = null;
  if (province?.coastal) {
    const [x, z] = province.center;
    search: for (let radius = 8; radius <= 1200; radius += 16) {
      const samples = Math.max(16, Math.ceil(2 * Math.PI * radius / 20));
      for (let angle = 0; angle < samples; angle++) {
        const a = angle * 2 * Math.PI / samples;
        const point = { x: wrapX(x + Math.cos(a) * radius, world.width), z: z + Math.sin(a) * radius };
        if (!isWater(world, point)) continue;
        for (let side = 0; side < 8; side++) {
          const direction = side * Math.PI / 4;
          if (world.provinceAt(wrapX(point.x + Math.cos(direction) * 18, world.width), point.z + Math.sin(direction) * 18) === provinceId) {
            found = point; break search;
          }
        }
      }
    }
  }
  cache.set(provinceId, found); return found;
}
export function shipyardLaunchPoint(world: WorldData, provinceId: number): Point | null {
  return world.provinces.find((province) => province.id === provinceId)?.urban
    ? navalLaunchPoint(world, provinceId) : null;
}

export function mayLandAt(ctx: SimContext, countryId: number, x: number, z: number): boolean {
  const provinceId = ctx.world.provinceAt(x, z);
  const ownerId = ctx.state.provinceOwners[provinceId] ?? 0;
  return provinceId >= 0 && canAiEnterProvince(ctx, countryId, provinceId)
    && (ownerId === 0 || hasPassage(ctx.state, countryId, ownerId) || areHostile(ctx.state, countryId, ownerId));
}
export function issueFleetMove(ctx: SimContext, army: ArmyStack, x: number, z: number, intent: 'move' | 'attack', target?: MoveOrder['target']): CommandResult {
  if (army.upgrade) return { ok: false, reason: 'Fleet is upgrading.' };
  const route = waterRoute(ctx.world, army, { x, z });
  if (!route) return { ok: false, reason: 'No navigable water route. Fleets cannot cross land.' };
  army.airDefenseTargetArmyId = undefined;
  army.navalLandingNodeId = undefined;
  army.airfieldStop = undefined;
  army.navalRoute = route; army.order = { serial: ctx.state.nextOrderId++, path: [], destX: x, destZ: z, intent, target, edgeProgress: 0 };
  army.status = 'atSea'; army.edge = null;
  army.navalTargetArmyId = intent === 'attack' && target?.kind === 'army' ? target.armyId : null;
  if (army.artillery) { army.artillery.targetArmyId = null; army.artillery.manualTarget = false; }
  return { ok: true };
}
export function isSubmerged(army: ArmyStack): boolean {
  return army.units.length > 0 && army.units.every(group => unitType(group.typeId).baseId === 'submarine');
}

export function fleetAttackRange(army: ArmyStack, target?: ArmyStack): number {
  const submerged = target && isSubmerged(target);
  return Math.max(24, ...army.units.map((group) => {
    const type = unitType(group.typeId);
    return transportStatsForGroup(army, group.typeId) || submerged && type.baseId === 'cruiser' ? 0 : type.engagementRange;
  }));
}
export function stepFleetMovement(
  ctx: SimContext, army: ArmyStack, dtHours: number, positions: SpatialIndex<ArmyStack>,
  heldContacts: Set<string>,
): void {
  const pursued = army.navalTargetArmyId ? ctx.state.armies[army.navalTargetArmyId] : undefined;
  const target = pursued && !isAirborne(pursued) ? pursued : undefined;
  if (army.navalTargetArmyId && !target) {
    army.navalTargetArmyId = null;
    army.order = null;
    army.navalRoute = [];
    if (army.artillery) army.artillery = { targetArmyId: null, manualTarget: false };
  }
  if (target && !army.order && !army.upgrade && isWater(ctx.world, target)
    && wrappedDistance(army.x, army.z, target.x, target.z, ctx.world.width) > fleetAttackRange(army, target)
    && computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId).get(target.id) !== 'hidden') {
    issueFleetMove(ctx, army, target.x, target.z, 'attack', {kind:'army',armyId:target.id,lastKnownX:target.x,lastKnownZ:target.z});
  }
  if (target && army.order) {
    const visible = computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId).get(target.id) !== 'hidden';
    if (visible && wrappedDistance(army.x, army.z, target.x, target.z, ctx.world.width) <= fleetAttackRange(army, target)) {
      army.order = null; army.navalRoute = [];
      if (army.artillery) { army.artillery.targetArmyId = target.id; army.artillery.manualTarget = true; }
      return;
    }
    // Chase visible movement, never a hidden target's live coordinates.
    const last = army.navalRoute?.at(-1);
    if (visible && isWater(ctx.world, target) && last && wrappedDistance(last.x, last.z, target.x, target.z, ctx.world.width) > 24) {
      const route = waterRoute(ctx.world, army, target);
      if (route) { army.navalRoute = route; Object.assign(army.order, {destX: target.x, destZ: target.z}); }
    }
  }
  let budget = fleetBaseSpeed(army) * GAME_PACE.movement.scale * supplyEffectiveness(army) * Math.max(0, dtHours);
  while (army.order && army.navalRoute?.length && budget > 0) {
    const next = army.navalRoute[0], distance = wrappedDistance(army.x, army.z, next.x, next.z, ctx.world.width);
    const fraction = distance > 0 ? Math.min(1, budget / distance) : 1;
    const point = {
      x: wrapX(army.x + wrappedDeltaX(army.x, next.x, ctx.world.width) * fraction, ctx.world.width),
      z: army.z + (next.z - army.z) * fraction,
    };
    const contact = navalCamouflagedContact(ctx, army, point, positions);
    army.x = contact?.point.x ?? point.x;
    army.z = contact?.point.z ?? point.z;
    if (contact) {
      heldContacts.add(contact.opponent.id);
      return;
    }
    budget -= distance;
    if (fraction < 1) break;
    army.x = next.x;
    army.z = next.z;
    army.navalRoute.shift();
  }
  if (army.navalRoute?.length) return;
  const landing = army.navalLandingNodeId;
  army.navalLandingNodeId = undefined;
  if (landing === undefined || !army.order) {
    army.order = null;
    return;
  }
  const x = ctx.graph.nodeX[landing], z = ctx.graph.nodeZ[landing];
  if (!mayLandAt(ctx, army.ownerCountryId, x, z)) {
    army.order = null;
    army.queuedOrderError = 'This landing port is no longer accessible.';
    army.airfieldStop = undefined;
    return;
  }
  army.x = x;
  army.z = z;
  army.graphNodeId = landing;
  army.status = 'disembarking';
  army.navalCrossing = { fromNodeId: landing, toNodeId: landing, hoursRemaining: GAME_PACE.movement.navalDwellHours };
}
