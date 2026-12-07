import { operationalAirbase, AIRBASE_REFUEL_HOURS } from './bases';
import type { AirMission, AirPoint } from './state';
import type { SimContext } from '../sim-context';
import type { CommandResult } from '../commands/types';
import { nearestNode } from '../movement/graph';
import { wrapX, wrappedDeltaX, wrappedDistance } from '../geometry';
import { stackBaseSpeed, type ArmyStack } from '../units/army';
import { unitType } from '../units/unit-catalog';
import { firstCeasefireEntry } from '../diplomacy/ceasefire-movement';
import { breakCeasefire } from '../diplomacy/war';
import { supplyEffectiveness } from '../combat/supply';

export function aircraftRadius(army: ArmyStack): number {
  return Math.min(...army.units.map(group => unitType(group.typeId).operationalRadius ?? 0));
}

export function withinOperationalRange(ctx: Pick<SimContext, 'state' | 'world'>, army: ArmyStack, point: AirPoint, margin = 0): boolean {
  const home = operationalAirbase(ctx, army.ownerCountryId, army.air?.homeProvinceId);
  return Boolean(home && wrappedDistance(home.center[0], home.center[1], point.x, point.z, ctx.world.width) + margin <= aircraftRadius(army));
}

export function airMissionDestination(ctx: Pick<SimContext, 'state' | 'world'>, army: ArmyStack): AirPoint | undefined {
  const mission = army.air?.mission;
  if (!mission) return undefined;
  const base = operationalAirbase(ctx, army.ownerCountryId, mission.provinceId);
  return base && { x: base.center[0], z: base.center[1] };
}

function flightWarnings(ctx: SimContext, army: ArmyStack, destination: AirPoint, confirmed: readonly number[]): CommandResult | undefined {
  const ignored = new Set(confirmed);
  const required: number[] = [];
  for (;;) {
    const entry = firstCeasefireEntry(ctx, army.ownerCountryId, [army, destination], ignored);
    if (!entry) break;
    ignored.add(entry.owner);
    required.push(entry.owner);
  }
  if (required.length) return { ok: false, reason: 'This flight crosses ceasefire territory.', requiredWarCountryIds: required };
}

export function launchFlight(army: ArmyStack, mission: AirMission): void {
  const air = army.air!;
  if (air.refuelRemaining) {
    air.queued = mission;
    return;
  }
  air.mode = 'airborne';
  air.mission = mission;
  air.queued = undefined;
  air.lastError = undefined;
  army.order = null;
  army.edge = null;
  army.status = 'moving';
}

export function issueAirTransfer(
  ctx: SimContext, army: ArmyStack, x: number, z: number, confirmed: readonly number[],
): CommandResult {
  if (army.battleFrontIds?.length || army.status === 'engaged') return { ok: false, reason: 'Finish close combat before launch.' };
  const provinceId = ctx.world.provinceAt(x, z);
  const base = operationalAirbase(ctx, army.ownerCountryId, provinceId);
  if (!base) return { ok: false, reason: 'Select an owned operational airbase.' };
  if (army.air?.mode === 'grounded' && army.air.homeProvinceId === provinceId) return { ok: true };
  const target = { x: base.center[0], z: base.center[1] };
  if (!withinOperationalRange(ctx, army, target)) return { ok: false, reason: 'Airbase is outside operational range.' };
  const warning = flightWarnings(ctx, army, target, confirmed);
  if (warning) return warning;
  launchFlight(army, { kind: 'transfer', provinceId });
  return { ok: true };
}

export function returnFlight(army: ArmyStack, reason?: string): void {
  const air = army.air!;
  if (air.homeProvinceId !== undefined) air.mission = { kind: 'return', provinceId: air.homeProvinceId };
  if (reason) air.lastError = reason;
}

export function stopAirOperations(army: ArmyStack): boolean {
  const air = army.air!;
  air.queued = undefined;
  if (air.mode === 'airborne') returnFlight(army);
  else air.mission = undefined;
  return true;
}

export function landAt(ctx: SimContext, army: ArmyStack, provinceId: number, x: number, z: number): void {
  const air = army.air!;
  const level = ctx.state.provinceBuildings[provinceId]?.airbase ?? 1;
  air.mode = 'grounded';
  air.homeProvinceId = provinceId;
  air.mission = undefined;
  air.refuelTotal = AIRBASE_REFUEL_HOURS[level] ?? AIRBASE_REFUEL_HOURS[1];
  air.refuelRemaining = air.refuelTotal;
  army.x = x;
  army.z = z;
  army.graphNodeId = Math.max(0, nearestNode(ctx.graph, x, z));
  army.status = 'idle';
}

function advanceFlight(ctx: SimContext, army: ArmyStack, target: AirPoint, hours: number): boolean {
  const dx = wrappedDeltaX(army.x, target.x, ctx.world.width);
  const dz = target.z - army.z;
  const distance = Math.hypot(dx, dz);
  const progress = distance > 0 ? Math.min(1, hours * stackBaseSpeed(army) * supplyEffectiveness(army) / distance) : 1;
  const point = { x: wrapX(army.x + dx * progress, ctx.world.width), z: army.z + dz * progress };
  for (;;) {
    const entry = firstCeasefireEntry(ctx, army.ownerCountryId, [army, point]);
    if (!entry) break;
    breakCeasefire(ctx.state, army.ownerCountryId, entry.owner, ctx.wallTimeMs ?? Date.now());
  }
  army.x = point.x;
  army.z = point.z;
  return progress === 1;
}

export function stepAirMovement(ctx: SimContext, movementHours: number, combatHours: number): void {
  for (const army of Object.values(ctx.state.armies)) {
    const air = army.air;
    if (!air || army.upgrade || air.mode === 'truck') continue;
    let hours = movementHours;
    if (air.mode === 'grounded') {
      if (army.battleFrontIds?.length) continue;
      if (air.refuelRemaining && combatHours > 0) {
        const used = Math.min(air.refuelRemaining, combatHours);
        air.refuelRemaining = Math.max(0, air.refuelRemaining - used);
        hours *= 1 - used / combatHours;
      }
      if (air.refuelRemaining || !air.queued) continue;
      const queued = air.queued;
      const destination = operationalAirbase(ctx, army.ownerCountryId, queued.provinceId);
      if (!destination || !operationalAirbase(ctx, army.ownerCountryId, air.homeProvinceId)) {
        air.queued = undefined;
        air.lastError = 'The airbase is unavailable.';
        continue;
      }
      launchFlight(army, queued);
    }
    if (!air.mission) continue;
    let destination = airMissionDestination(ctx, army);
    if (!destination) {
      returnFlight(army, 'The destination airbase is unavailable.');
      destination = airMissionDestination(ctx, army);
    }
    if (destination && advanceFlight(ctx, army, destination, hours)) {
      landAt(ctx, army, air.mission.provinceId, destination.x, destination.z);
    }
  }
}
