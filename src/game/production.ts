import { shipyardLaunchPoint } from './naval/navigation';
import { armyCamouflageLevel, isNativeNavy } from './units/army';
import { wrappedDistance } from './geometry';
import { armyAtNode } from './movement/position';
/**
 * Provincial unit production.
 *
 * A player-owned province with the right building can queue units. Cost
 * is paid up front; the active order advances in game time; on completion the
 * unit spawns at the province's movement node and auto-stacks with any friendly
 * army already there.
 */

import type { SimContext } from './sim-context';
import type { ProductionOrder } from './game-state';
import type { BuildingId } from './units/unit-types';
import { BASE_UNIT_IDS, UNIT_TYPE_BY_ID, unitLevelCap, unitType } from './units/unit-catalog';
import { GAME_PACE } from './pacing';
import { TECHNOLOGY_LABELS, TECHNOLOGY_MAX_LEVEL, technologyLevels } from './technology';
import { generatedArmyName, makeGroup, mergeStacks, type ArmyStack } from './units/army';
import { nearestNode } from './movement/graph';
import { issueMoveOrder } from './units/movement';
import { TECHNOLOGY_REQUIRED_PHASE } from './technology-branches';
import { provinceQueueLimitReason } from './province-queue-limit';


export interface ProduceResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly orderId?: string;
}

function buildingLevel(session: SimContext, provinceId: number, building: BuildingId): number {
  return session.state.provinceBuildings[provinceId]?.[building] ?? 0;
}

/** Work per training-clock hour at each finished facility level. */
export const UNIT_PRODUCTION_RATE_BY_LEVEL = GAME_PACE.training.facilityWorkRateByLevel;

export function unitProductionWorkRate(
  session: SimContext, provinceId: number, unitTypeId: string,
): number {
  const type = UNIT_TYPE_BY_ID.get(unitTypeId);
  if (!type) return 0;
  const level = Math.min(TECHNOLOGY_MAX_LEVEL, buildingLevel(session, provinceId, type.requiredBuilding));
  if (!level || (type.domain === 'naval' && !shipyardLaunchPoint(session.world, provinceId))) return 0;
  const base = session.state.provinceEconomies?.[provinceId]?.productionCapacity ?? 1;
  return base * UNIT_PRODUCTION_RATE_BY_LEVEL[level];
}

/** One option per family, at the country's highest researched level. */
export function producibleUnits(
  session: SimContext, provinceId: number, countryId: number,
): string[] {
  if (session.state.provinceOwners[provinceId] !== countryId) return [];
  const out: string[] = [];
  const country = session.state.countries[countryId];
  const tech = technologyLevels(country);
  for (const baseId of BASE_UNIT_IDS) {
    const base = UNIT_TYPE_BY_ID.get(baseId)!;
    if ((country?.phase ?? 1) < (TECHNOLOGY_REQUIRED_PHASE[base.technology] ?? 1)) continue;
    const level = Math.min(tech[base.technology], unitLevelCap(baseId));
    const id = level === 1 ? baseId : `${baseId}-l${level}`;
    if (unitProductionWorkRate(session, provinceId, id) > 0) out.push(id);
  }
  return out;
}

export function queueUnit(
  session: SimContext, provinceId: number, unitTypeId: string,
  countryId: number,
): ProduceResult {
  if (session.state.provinceOwners[provinceId] !== countryId) {
    return { ok: false, reason: 'Not your province.' };
  }
  const type = UNIT_TYPE_BY_ID.get(unitTypeId);
  if (!type) return { ok: false, reason: 'Unknown unit.' };
  const limit = provinceQueueLimitReason('training', session.state.productionQueues[provinceId]?.length ?? 0);
  if (limit) return { ok: false, reason: limit };
  if (unitProductionWorkRate(session, provinceId, type.id) <= 0) {
    return { ok: false, reason: type.domain === 'naval'
      ? 'Requires a Shipyard in a city with navigable sea access.'
      : `Requires a ${TECHNOLOGY_LABELS[type.requiredBuilding]}.` };
  }
  const country = session.state.countries[countryId];
  if (!country) return { ok: false, reason: 'Unknown country.' };
  const phase = TECHNOLOGY_REQUIRED_PHASE[type.technology] ?? 1;
  if ((country.phase ?? 1) < phase) return { ok: false, reason: `Requires Phase ${phase}.` };
  const highestLevel = Math.min(technologyLevels(country)[type.technology], unitLevelCap(type.baseId));
  if (type.level > highestLevel) {
    return { ok: false, reason: `Requires ${TECHNOLOGY_LABELS[type.technology]} Level ${type.level}.` };
  }
  if (type.level < highestLevel) {
    return { ok: false, reason: 'Only the highest unlocked level may be trained.' };
  }
  for (const [key, amount] of Object.entries(type.buildCost)) {
    if ((country.stockpile as Record<string, number>)[key] < (amount ?? 0)) {
      return { ok: false, reason: `Not enough ${key}.` };
    }
  }
  for (const [key, amount] of Object.entries(type.buildCost)) {
    (country.stockpile as Record<string, number>)[key] -= amount ?? 0;
  }
  const order: ProductionOrder = {
    id: `ord-${session.state.nextOrderId}`,
    unitTypeId,
    ownerCountryId: countryId,
    paidCost: type.buildCost,
    progressWork: 0,
    totalWork: type.buildWork,
    progressHours: 0,
    totalHours: type.buildWork,
  };
  session.state.nextOrderId += 1;
  (session.state.productionQueues[provinceId] ??= []).push(order);
  return { ok: true, orderId: order.id };
}

export interface UnitCompletion {
  readonly provinceId: number;
  readonly unitTypeId: string;
  readonly armyId: string;
  readonly ownerCountryId: number;
}

/** Advance every queue; returns units finished this tick (for notifications). */
export function stepProduction(session: SimContext, dtHours: number): UnitCompletion[] {
  const completed: UnitCompletion[] = [];
  for (const [pidStr, queue] of Object.entries(session.state.productionQueues)) {
    const provinceId = Number(pidStr);
    // Drop any leading orders whose paying country no longer owns the province
    // (captured since it was queued). Cost is forfeit — v1 rule.
    while (queue.length > 0 && session.state.provinceOwners[provinceId] !== queue[0].ownerCountryId) {
      queue.shift();
    }
    if (queue.length === 0) continue;
    let remainingHours = dtHours;
    while (queue.length > 0 && remainingHours > 1e-12) {
    const active = queue[0];
    if (active.ownerCountryId !== session.state.provinceOwners[provinceId]) { queue.shift(); continue; }
    const rate = unitProductionWorkRate(session, provinceId, active.unitTypeId);
    if (rate <= 0) break;
    const total = active.totalWork ?? active.totalHours ?? 1;
    const progress = active.progressWork ?? active.progressHours ?? 0;
    const used = Math.min(remainingHours * rate, Math.max(0, total - progress));
    active.progressWork = progress + used;
    active.progressHours = active.progressWork;
    remainingHours -= used / rate;
    if (active.progressWork + 1e-12 < total) break;

    queue.shift();
    const armyId = spawnUnit(session, provinceId, active.unitTypeId, active.ownerCountryId);
    completed.push({ provinceId, unitTypeId: active.unitTypeId, armyId, ownerCountryId: active.ownerCountryId });

    // Rally point: march the fresh unit (or the idle stack it joined) toward it.
    const rally = session.state.rallyPoints[provinceId];
    const army = session.state.armies[armyId];
    if (rally && army && !army.air && !army.order && (army.status === 'idle' || (isNativeNavy(army) && army.status === 'atSea'))) {
      issueMoveOrder(session, armyId, rally.x, rally.z, 'move');
    }
  }
  }
  // Drop empty queues so the record stays sparse.
  for (const [pid, queue] of Object.entries(session.state.productionQueues)) {
    if (queue.length === 0) delete session.state.productionQueues[Number(pid)];
  }
  return completed;
}

function spawnUnit(
  session: SimContext, provinceId: number, unitTypeId: string, ownerCountryId: number,
): string {
  const world = session.world;
  const province = world.provinces.find((p) => p.id === provinceId);
  const [cx, cz] = province ? province.center : [world.width / 2, world.height / 2];
  // Uncapped: the nearest land node to the city, however far. A 500u cap used to
  // fail for cities set back from the road graph and fall back to node 0 — a
  // real node elsewhere on the map, which made pathfinding place the new stack
  // in the wrong place entirely.
  const node = nearestNode(session.graph, cx, cz);
  const fleet = unitType(unitTypeId).domain === 'naval';
  const aircraft = unitType(unitTypeId).domain === 'air';
  const launch = fleet ? shipyardLaunchPoint(world, provinceId) : null;
  if (fleet && !launch) throw new Error('Queued warship lost its navigable launch.');
  const nx = aircraft ? cx : launch?.x ?? (node >= 0 ? session.graph.nodeX[node] : cx);
  const nz = aircraft ? cz : launch?.z ?? (node >= 0 ? session.graph.nodeZ[node] : cz);

  // Auto-stack onto a friendly idle army already at that node.
  const existing = Object.values(session.state.armies)
    .filter((a) => !a.upgrade && a.ownerCountryId === ownerCountryId
      && (aircraft ? a.air?.mode === 'grounded' && a.air.homeProvinceId === provinceId
        && !a.air.refuelRemaining && !a.air.queued && !a.air.groundOrder : !a.air && isNativeNavy(a) === fleet)
      && (armyCamouflageLevel(a) > 0) === ((unitType(unitTypeId).camouflageLevel ?? 0) > 0) && (aircraft || (fleet ? wrappedDistance(a.x, a.z, nx, nz, world.width) < 26 : armyAtNode(session, a, node) && a.graphNodeId === node)) && !a.order
      && a.status !== 'engaged' && a.status !== 'retreating')
    .sort((a, b) => {
      const an = Number(a.id.replace(/^army-/, ''));
      const bn = Number(b.id.replace(/^army-/, ''));
      return (Number.isFinite(an) ? an : Number.MAX_SAFE_INTEGER)
        - (Number.isFinite(bn) ? bn : Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id);
    })[0];
  const group = makeGroup(unitTypeId, 1);
  if (existing) {
    const fresh: ArmyStack = {
      id: 'tmp', ownerCountryId, name: 'tmp',
      x: nx, z: nz, graphNodeId: node, units: [group],
      status: 'idle', order: null,

    };
    mergeStacks(existing, fresh);
    return existing.id;
  }
  const id = `army-${session.state.nextArmyId}`;
  session.state.nextArmyId += 1;
  session.state.armies[id] = {
    id,
    ownerCountryId,
    name: generatedArmyName(`${unitType(unitTypeId).name} Det.`),
    x: nx,
    z: nz,
    graphNodeId: node >= 0 ? node : 0,
    units: [group],
    ...(aircraft ? { air: { mode: 'grounded' as const, homeProvinceId: provinceId } } : {}),
    status: fleet ? 'atSea' : 'idle',
    order: null,


  };
  return id;
}
