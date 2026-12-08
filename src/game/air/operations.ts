import { airFacilityLevel, operationalAirbase, AIRBASE_REFUEL_HOURS, AIRBASE_ROAD_ACCESS } from './bases';
import { AIR_ENGAGEMENT_RADIUS, AIR_PATROL_RADIUS, isAirborne, type AirMission, type AirPoint } from './state';
import type { SimContext } from '../sim-context';
import type { AttackCommand, CommandResult } from '../commands/types';
import { nearestNode } from '../movement/graph';
import { wrapX, wrappedDeltaX, wrappedDistance } from '../geometry';
import { armyCamouflageLevel, generatedArmyName, isAircraftTruckGroup, stackBaseSpeed, stackUnitCount, SUPPLY_CAPACITY_PER_UNIT, type ArmyStack } from '../units/army';
import { mergeFormationAt } from '../units/formation-merging';
import { unitType } from '../units/unit-catalog';
import { firstCeasefireEntry } from '../diplomacy/ceasefire-movement';
import { breakCeasefire, declareTreatyWar, warDeclarationBlock } from '../diplomacy/war';
import { supplyEffectiveness } from '../combat/supply';
import { startTruckMove } from './trucks';
import { activeTreaty, areHostile } from '../diplomacy/treaty-effects';
import { relationOf } from '../game-state';
import { computeArmyVisibility, type ContactLevel } from '../visibility';
import { firstCamouflagedContact } from '../combat/contact';
import { SpatialIndex } from '../spatial-index';

type AirContext = Pick<SimContext, 'state' | 'world'>;

export function aircraftRadius(army: ArmyStack): number {
  return army.units.length ? Math.min(...army.units.map(group => unitType(group.typeId).operationalRadius ?? 0)) : 0;
}

export function withinOperationalRange(ctx: Pick<SimContext, 'state' | 'world'>, army: ArmyStack, point: AirPoint, margin = 0): boolean {
  const home = operationalAirbase(ctx, army.ownerCountryId, army.air?.homeProvinceId);
  return Boolean(home && wrappedDistance(home.center[0], home.center[1], point.x, point.z, ctx.world.width) + margin <= aircraftRadius(army));
}

export function airMissionDestination(
  ctx: AirContext, army: ArmyStack, visibility?: ReadonlyMap<string, ContactLevel>,
): AirPoint | undefined {
  const mission = army.air?.mission;
  if (!mission) return undefined;
  if (mission.kind === 'attack') {
    const target = airAttackTarget(ctx, army, mission.targetArmyId, visibility);
    return target && { x: target.x, z: target.z };
  }
  if (mission.kind === 'patrol') return army.status === 'idle' ? undefined : mission.center;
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
  if (air.refuelRemaining || air.mission?.kind === 'return' || air.mission?.kind === 'divert') {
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

export function airAttackTarget(
  ctx: AirContext, army: ArmyStack, targetArmyId: string, visibility?: ReadonlyMap<string, ContactLevel>,
): ArmyStack | undefined {
  const target = ctx.state.armies[targetArmyId];
  if (!target || target.retreat?.protected || !areHostile(ctx.state, army.ownerCountryId, target.ownerCountryId)
    || !withinOperationalRange(ctx, army, target)) return undefined;
  const contact = (visibility ?? computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId)).get(targetArmyId);
  return contact && contact !== 'hidden' ? target : undefined;
}

export function issueAerialAttack(ctx: SimContext, army: ArmyStack, command: AttackCommand): CommandResult {
  const air = army.air!;
  if (air.mode === 'truck') return { ok: false, reason: 'Prepare at an airbase before launching a mission.' };
  if (army.battleFrontIds?.length || army.status === 'engaged') return { ok: false, reason: 'Finish close combat before launch.' };
  if (command.target.kind !== 'army') return { ok: false, reason: 'Select a detected enemy formation.' };
  const target = ctx.state.armies[command.target.armyId];
  const contact = target && computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId).get(target.id);
  if (!target || !contact || contact === 'hidden' || target.retreat?.protected) {
    return { ok: false, reason: 'No eligible detected target.' };
  }
  if (target.ownerCountryId === army.ownerCountryId || relationOf(ctx.state, army.ownerCountryId, target.ownerCountryId) === 'allied') {
    return { ok: false, reason: 'Select an enemy formation.' };
  }
  const warRequired = !areHostile(ctx.state, army.ownerCountryId, target.ownerCountryId);
  if (warRequired) {
    if (activeTreaty(ctx.state, army.ownerCountryId, target.ownerCountryId, 'ceasefire')) {
      return { ok: false, reason: 'This formation is protected by a ceasefire.' };
    }
    const block = warDeclarationBlock(ctx.state, army.ownerCountryId, target.ownerCountryId);
    if (block) return { ok: false, reason: block };
  }
  if (!withinOperationalRange(ctx, army, target)) return { ok: false, reason: 'Target is outside operational range.' };
  const confirmed = command.confirmedWarCountryIds ?? [];
  const warning = flightWarnings(ctx, army, target, confirmed);
  const required = new Set(warning?.requiredWarCountryIds);
  if (warRequired && !confirmed.includes(target.ownerCountryId)) required.add(target.ownerCountryId);
  if (required.size) return { ok: false, reason: warning?.reason ?? 'War declaration required.', requiredWarCountryIds: [...required] };
  if (warRequired) declareTreatyWar(ctx.state, army.ownerCountryId, target.ownerCountryId, ctx.wallTimeMs);
  air.groundOrder = undefined;
  launchFlight(army, { kind: 'attack', targetArmyId: target.id, repeat: command.repeat === true });
  return { ok: true };
}

export function issuePatrol(ctx: SimContext, army: ArmyStack, x: number, z: number, confirmed: readonly number[] = []): CommandResult {
  if (!army.air || army.air.mode === 'truck') return { ok: false, reason: 'Prepare aircraft at an airbase before patrolling.' };
  if (army.battleFrontIds?.length || army.status === 'engaged') return { ok: false, reason: 'Finish close combat before launch.' };
  if (!Number.isFinite(x) || !Number.isFinite(z) || x < 0 || x > ctx.world.width || z < 0 || z > ctx.world.height) {
    return { ok: false, reason: 'Select a patrol center on the map.' };
  }
  const center = { x: wrapX(x, ctx.world.width), z };
  if (!withinOperationalRange(ctx, army, center, AIR_PATROL_RADIUS)) {
    return { ok: false, reason: 'The entire patrol area must fit within operational range.' };
  }
  const warning = flightWarnings(ctx, army, center, confirmed);
  if (warning) return warning;
  army.air.groundOrder = undefined;
  launchFlight(army, { kind: 'patrol', center });
  return { ok: true };
}

export function issueAircraftMove(
  ctx: SimContext, army: ArmyStack, x: number, z: number, confirmed: readonly number[],
): CommandResult {
  if (army.battleFrontIds?.length || army.status === 'engaged') return { ok: false, reason: 'Finish close combat before launch.' };
  const provinceId = ctx.world.provinceAt(x, z);
  const base = operationalAirbase(ctx, army.ownerCountryId, provinceId);
  const air = army.air!;
  if (air.mode === 'grounded' && base && air.homeProvinceId === provinceId && provinceId !== undefined) return { ok: true };
  const target = base && { x: base.center[0], z: base.center[1] };
  if (target && withinOperationalRange(ctx, army, target)) {
    const warning = flightWarnings(ctx, army, target, confirmed);
    if (warning) return warning;
    air.groundOrder = undefined;
    if (air.mission?.kind === 'return') air.queued = { kind: 'transfer', provinceId };
    else launchFlight(army, { kind: 'transfer', provinceId });
    return { ok: true };
  }
  if (provinceId < 0) return { ok: false, reason: 'Select a land destination or a friendly airbase.' };
  const groundOrder = { x, z, confirmed: [...confirmed] };
  if (air.mode === 'grounded' && !air.refuelRemaining) return startTruckMove(ctx, army, groundOrder);
  air.groundOrder = groundOrder;
  air.queued = undefined;
  if (air.mode === 'airborne') returnFlight(army);
  return { ok: true };
}

export function returnFlight(army: ArmyStack, reason?: string): void {
  const air = army.air!;
  if (air.mission?.kind === 'divert') return;
  if (air.homeProvinceId !== undefined) air.mission = { kind: 'return', provinceId: air.homeProvinceId };
  if (reason) air.lastError = reason;
}

export function stopAirOperations(army: ArmyStack): boolean {
  const air = army.air!;
  air.queued = undefined;
  air.groundOrder = undefined;
  if (air.mode === 'airborne') returnFlight(army);
  else air.mission = undefined;
  return true;
}

export function landAt(ctx: SimContext, army: ArmyStack, provinceId: number, x: number, z: number): void {
  const air = army.air!;
  const level = airFacilityLevel(ctx.state.provinceBuildings[provinceId]) || 1;
  air.mode = 'grounded';
  air.homeProvinceId = provinceId;
  if (air.mission?.kind === 'divert') air.lastError = undefined;
  air.mission = undefined;
  air.stranded = undefined;
  air.refuelTotal = AIRBASE_REFUEL_HOURS[level] ?? AIRBASE_REFUEL_HOURS[1];
  air.refuelRemaining = air.refuelTotal;
  army.x = x;
  army.z = z;
  army.graphNodeId = Math.max(0, nearestNode(ctx.graph, x, z));
  army.status = 'idle';
}

function advanceFlight(
  ctx: SimContext, army: ArmyStack, target: AirPoint, hours: number, positions: SpatialIndex<ArmyStack> | undefined,
  heldContacts: Set<string>,
): boolean {
  const dx = wrappedDeltaX(army.x, target.x, ctx.world.width);
  const dz = target.z - army.z;
  const distance = Math.hypot(dx, dz);
  const progress = distance > 0 ? Math.min(1, hours * stackBaseSpeed(army) * supplyEffectiveness(army) / distance) : 1;
  const destination = { x: wrapX(army.x + dx * progress, ctx.world.width), z: army.z + dz * progress };
  const contact = !positions || army.retreat?.protected ? undefined : firstCamouflagedContact(ctx, army, destination, AIR_ENGAGEMENT_RADIUS,
    positions.query(army.x, army.z, distance * progress + AIR_ENGAGEMENT_RADIUS)
      .filter(other => isAirborne(other) && !other.retreat?.protected));
  const point = contact?.point ?? destination;
  if (contact) heldContacts.add(contact.opponent.id);
  for (;;) {
    const entry = firstCeasefireEntry(ctx, army.ownerCountryId, [army, point]);
    if (!entry) break;
    breakCeasefire(ctx.state, army.ownerCountryId, entry.owner, ctx.wallTimeMs ?? Date.now());
  }
  army.x = point.x;
  army.z = point.z;
  positions?.update(army);
  return !contact && progress === 1;
}

/** Trucks unpack only after a formation stops at the airfield or its ordered road access. */
function unpackStoppedAircraft(ctx: SimContext, army: ArmyStack): ArmyStack | undefined {
  if (army.status !== 'idle' || army.order || army.transport || army.upgrade || army.battleFrontIds?.length) return;
  const provinceId = ctx.world.provinceAt(army.x, army.z);
  const base = operationalAirbase(ctx, army.ownerCountryId, army.airfieldStop?.provinceId ?? provinceId);
  if (!base) return;
  const distance = wrappedDistance(army.x, army.z, base.center[0], base.center[1], ctx.world.width);
  const stop = army.airfieldStop;
  const atRequestedStop = stop && stop.x === army.x && stop.z === army.z;
  if (distance > 0.5 && !(distance <= AIRBASE_ROAD_ACCESS && (atRequestedStop || army.air?.truckBaseId === base.id))) return;
  const groups = army.units.filter(group => isAircraftTruckGroup(army, group));
  if (!groups.length) return;
  let wing = army;
  if (groups.length < army.units.length) {
    const id = `army-${ctx.state.nextArmyId++}`;
    const count = stackUnitCount(army);
    const capacity = groups.reduce((sum, group) => sum + group.count * SUPPLY_CAPACITY_PER_UNIT, 0);
    const supply = (army.supply ?? count * SUPPLY_CAPACITY_PER_UNIT) * capacity / (count * SUPPLY_CAPACITY_PER_UNIT);
    wing = { id, ownerCountryId: army.ownerCountryId, name: generatedArmyName('Aircraft Detachment'),
      nameOrigin: { kind: 'generated' }, x: army.x, z: army.z, graphNodeId: army.graphNodeId, units: groups, status: 'idle', order: null,
      supply, supplyCapacity: capacity, inSupply: army.inSupply, stance: army.stance };
    army.units = army.units.filter(group => !groups.includes(group));
    army.supplyCapacity = count * SUPPLY_CAPACITY_PER_UNIT - capacity;
    army.supply = (army.supply ?? count * SUPPLY_CAPACITY_PER_UNIT) - supply;
    ctx.state.armies[id] = wing;
  }
  army.airfieldStop = undefined;
  wing.air = { mode: 'grounded', homeProvinceId: base.id };
  wing.edge = null;
  landAt(ctx, wing, base.id, base.center[0], base.center[1]);
  return wing;
}

export function stepAirMovement(ctx: SimContext, movementHours: number, combatHours: number): void {
  const armies = Object.values(ctx.state.armies).filter(army => army.air || army.units.some(group => isAircraftTruckGroup(army, group)));
  if (!armies.length) return;
  const positions = armies.some(army => army.air && armyCamouflageLevel(army) > 0)
    ? new SpatialIndex(armies, ctx.world.width) : undefined;
  const heldContacts = new Set<string>();
  const airPositions = new Map(armies.filter(isAirborne).map(army => [army.id, { x: army.x, z: army.z }]));
  const visions = new Map<number, ReturnType<typeof computeArmyVisibility>>();
  const transferred: ArmyStack[] = [];
  function visibleTo(army: ArmyStack) {
    let vision = visions.get(army.ownerCountryId);
    if (!vision) {
      vision = computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId);
      visions.set(army.ownerCountryId, vision);
    }
    return vision;
  }
  for (const army of armies) {
    const air = army.air;
    if (!air || air.mode === 'truck') {
      const unpacked = unpackStoppedAircraft(ctx, army);
      if (unpacked) transferred.push(unpacked);
      continue;
    }
    if (army.upgrade || heldContacts.has(army.id)) continue;
    let hours = movementHours;
    if (air.mode === 'grounded') {
      if (army.battleFrontIds?.length) continue;
      if (air.refuelRemaining && combatHours > 0) {
        const used = Math.min(air.refuelRemaining, combatHours);
        air.refuelRemaining = Math.max(0, air.refuelRemaining - used);
        hours *= 1 - used / combatHours;
      }
      if (air.refuelRemaining) continue;
      if (air.groundOrder) {
        const order = air.groundOrder;
        air.groundOrder = undefined;
        const result = startTruckMove(ctx, army, order);
        if (!result.ok) air.lastError = result.reason;
        continue;
      }
      if (!air.queued) continue;
      const queued = air.queued;
      const destination = queued.kind === 'attack' ? airAttackTarget(ctx, army, queued.targetArmyId, visibleTo(army))
        : queued.kind === 'patrol' ? withinOperationalRange(ctx, army, queued.center, AIR_PATROL_RADIUS)
        : operationalAirbase(ctx, army.ownerCountryId, queued.provinceId);
      if (!destination || !operationalAirbase(ctx, army.ownerCountryId, air.homeProvinceId)) {
        air.queued = undefined;
        air.lastError = queued.kind === 'attack' ? 'The target is no longer available.' : 'The airbase is unavailable.';
        continue;
      }
      launchFlight(army, queued);
    }
    if (!air.mission) continue;
    if (air.mission.kind === 'attack') {
      const target = airAttackTarget(ctx, army, air.mission.targetArmyId, visibleTo(army));
      if (!target) {
        returnFlight(army, 'The target is no longer detected, hostile, or within range.');
        continue;
      }
      const position = airPositions.get(target.id) ?? target;
      if (wrappedDistance(army.x, army.z, position.x, position.z, ctx.world.width) > AIR_ENGAGEMENT_RADIUS) {
        advanceFlight(ctx, army, position, hours, positions, heldContacts);
      }
      continue;
    }
    if (air.mission.kind === 'patrol') {
      if (!withinOperationalRange(ctx, army, air.mission.center, AIR_PATROL_RADIUS)) {
        returnFlight(army, 'The patrol area is outside operational range.');
      } else if (advanceFlight(ctx, army, air.mission.center, hours, positions, heldContacts)) {
        army.status = 'idle';
      }
      continue;
    }
    const provinceId = air.mission.provinceId;
    let destination = airMissionDestination(ctx, army);
    if (!destination) {
      returnFlight(army, 'The destination airbase is unavailable.');
      destination = airMissionDestination(ctx, army);
    }
    if (destination && advanceFlight(ctx, army, destination, hours, positions, heldContacts)) {
      const transfer = air.mission?.kind === 'transfer';
      landAt(ctx, army, air.mission?.kind === 'return' ? air.mission.provinceId : provinceId, destination.x, destination.z);
      if (transfer) transferred.push(army);
    }
  }
  for (const army of transferred) {
    if (ctx.state.armies[army.id]) mergeFormationAt(ctx, army);
  }
}
