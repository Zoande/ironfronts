import type { SimContext } from '../sim-context';
import type { ArmyStack, UnitGroup } from '../units/army';
import { armyCamouflageLevel, isAircraftTruckGroup, stackUnitCount } from '../units/army';
import { unitType } from '../units/unit-catalog';
import { wrappedDistance } from '../geometry';
import { combatDomain, transportStatsForGroup } from '../naval/transport';
import { addDamage, applyPendingDamage, calculateDamage, type PendingDamage } from '../combat/damage';
import { removeArmyFromAllFronts } from '../combat/fronts';
import { allowsCombatInitiation, mayInitiateCombat, revealFiringArmy } from '../combat/targeting';
import type { CombatEvent } from '../combat/events';
import { airAttackTarget, returnFlight, withinOperationalRange } from './operations';
import { isAirborne, AIR_ENGAGEMENT_RADIUS, AIR_PATROL_MULTIPLIER, AIR_PATROL_RADIUS, FIGHTER_AIR_PATROL_MULTIPLIER } from './state';
import { computeArmyVisibility } from '../visibility';
import { SpatialIndex } from '../spatial-index';
import { areHostile } from '../diplomacy/treaty-effects';
import { CONTACT_EPSILON, contactPairKey } from '../combat/contact';
import { stepAntiAir } from '../combat/anti-air';
import { fortDefenseMultiplier } from '../combat/forts';

export function airReturnFire(army: ArmyStack, group: UnitGroup) {
  const type = unitType(group.typeId);
  if (isAirborne(army)) return type.defense;
  const transport = combatDomain(army) === 'naval' ? transportStatsForGroup(army, group.typeId) : null;
  return { soft: 0, light: 0, heavy: 0, aircraft: transport?.airDefense ?? (army.air || isAircraftTruckGroup(army, group) ? 1 : type.airDefense ?? 0) };
}

function patrolAttackProfile(_army: ArmyStack, group: UnitGroup) {
  const type = unitType(group.typeId);
  if (type.baseId !== 'light-fighter') return type.attack;
  const aircraft = (type.attack.aircraft ?? 0) * FIGHTER_AIR_PATROL_MULTIPLIER / AIR_PATROL_MULTIPLIER;
  return { ...type.attack, aircraft };
}

export function stepAerialCombat(ctx: SimContext, dt: number, events: CombatEvent[], combatants?: Set<string>): Set<string> {
  const armies = Object.values(ctx.state.armies);
  const airborne = armies.filter(isAirborne);
  if (dt <= 0 || !airborne.length) return new Set();
  const attackers = airborne.filter(army => army.air?.mission?.kind === 'attack');
  const patrols = airborne.filter(army => army.air?.mission?.kind === 'patrol' && army.status === 'idle');
  const concealed = airborne.filter(army => armyCamouflageLevel(army) > 0);
  const exchanged = new Set<string>();
  const fortifiedReturn = (army: ArmyStack) => fortDefenseMultiplier(ctx, army);
  const pending = new Map<string, PendingDamage>();
  const defenseFired = stepAntiAir(ctx, dt, events, pending, combatants);
  const completed = new Set<string>();
  const hitBy = new Map<string, number>();
  const targets = new Map<string, ArmyStack>();
  const vision = new Map<number, ReturnType<typeof computeArmyVisibility>>();
  function visibleTo(countryId: number) {
    let seen = vision.get(countryId);
    if (!seen) {
      seen = computeArmyVisibility(ctx.state, ctx.world, countryId);
      vision.set(countryId, seen);
    }
    return seen;
  }
  function recordExchange(attacker: ArmyStack, target: ArmyStack, show: boolean) {
    combatants?.add(attacker.id);
    combatants?.add(target.id);
    revealFiringArmy(ctx, attacker);
    revealFiringArmy(ctx, target);
    hitBy.set(attacker.id, target.ownerCountryId);
    hitBy.set(target.id, attacker.ownerCountryId);
    if (show) events.push({ kind: 'bombardment', weapon: 'air', attacker: attacker.ownerCountryId, defender: target.ownerCountryId,
      armyId: attacker.id, targetArmyId: target.id, x: target.x, z: target.z });
  }
  for (const attacker of attackers) {
    const mission = attacker.air!.mission!;
    if (mission.kind !== 'attack') continue;
    const target = airAttackTarget(ctx, attacker, mission.targetArmyId, visibleTo(attacker.ownerCountryId));
    if (target && wrappedDistance(attacker.x, attacker.z, target.x, target.z, ctx.world.width) <= AIR_ENGAGEMENT_RADIUS + CONTACT_EPSILON) {
      targets.set(attacker.id, target);
    }
  }
  for (const attacker of attackers) {
    const target = targets.get(attacker.id);
    if (!target || completed.has(attacker.id)) continue;
    const reciprocal = targets.get(target.id) === attacker;
    addDamage(pending, calculateDamage([attacker], 'attack', [target], 1), attacker.ownerCountryId);
    addDamage(pending, calculateDamage([target], reciprocal ? 'attack' : 'defense', [attacker], 1,
      reciprocal ? undefined : fortifiedReturn, reciprocal ? undefined : airReturnFire), target.ownerCountryId);
    for (const wing of reciprocal ? [attacker, target] : [attacker]) {
      const mission = wing.air!.mission!;
      if (mission.kind !== 'attack') continue;
      if (mission.repeat) wing.air!.queued = mission;
      returnFlight(wing);
      completed.add(wing.id);
    }
    if (armyCamouflageLevel(attacker) || armyCamouflageLevel(target)) exchanged.add(contactPairKey(attacker.id, target.id));
    recordExchange(attacker, target, true);
  }
  const patrolHours = dt * AIR_PATROL_MULTIPLIER;
  if (patrols.length) {
    const index = new SpatialIndex(armies, ctx.world.width);
    for (const patrol of patrols) {
      const mission = patrol.air?.mission;
      if (mission?.kind !== 'patrol' || !withinOperationalRange(ctx, patrol, mission.center, AIR_PATROL_RADIUS)) continue;
      const seen = visibleTo(patrol.ownerCountryId);
      for (const target of index.query(mission.center.x, mission.center.z, AIR_PATROL_RADIUS)) {
        const contact = seen.get(target.id);
        if (!contact || contact === 'hidden' || target.retreat?.protected
          || !areHostile(ctx.state, patrol.ownerCountryId, target.ownerCountryId)
          || !allowsCombatInitiation(ctx, patrol, target)) continue;
        const pair = contactPairKey(patrol.id, target.id);
        if (exchanged.has(pair)) continue;
        exchanged.add(pair);
        addDamage(pending, calculateDamage([patrol], 'attack', [target], patrolHours, undefined, patrolAttackProfile), patrol.ownerCountryId);
        const reverse = target.air?.mission;
        const reciprocal = !patrol.retreat?.protected && isAirborne(target) && target.status === 'idle' && reverse?.kind === 'patrol'
          && withinOperationalRange(ctx, target, reverse.center, AIR_PATROL_RADIUS)
          && wrappedDistance(reverse.center.x, reverse.center.z, patrol.x, patrol.z, ctx.world.width) <= AIR_PATROL_RADIUS
          && (visibleTo(target.ownerCountryId).get(patrol.id) ?? 'hidden') !== 'hidden'
          && allowsCombatInitiation(ctx, target, patrol);
        const returnFire = reciprocal
          ? calculateDamage([target], 'attack', [patrol], patrolHours, undefined, patrolAttackProfile)
          : calculateDamage([target], 'defense', [patrol], patrolHours, fortifiedReturn, airReturnFire);
        addDamage(pending, returnFire, target.ownerCountryId);
        recordExchange(patrol, target, ctx.state.simulationTick % 10 === 0);
      }
    }
  }
  if (concealed.length) {
    const index = new SpatialIndex(airborne, ctx.world.width);
    for (const wing of concealed) {
      if (wing.retreat?.protected) continue;
      for (const other of index.query(wing.x, wing.z, AIR_ENGAGEMENT_RADIUS + CONTACT_EPSILON)) {
        const pair = contactPairKey(wing.id, other.id);
        if (exchanged.has(pair) || other.retreat?.protected
          || !areHostile(ctx.state, wing.ownerCountryId, other.ownerCountryId)
          || wrappedDistance(wing.x, wing.z, other.x, other.z, ctx.world.width) > AIR_ENGAGEMENT_RADIUS + CONTACT_EPSILON) continue;
        const wingInitiates = mayInitiateCombat(ctx, wing, other);
        const otherInitiates = mayInitiateCombat(ctx, other, wing);
        if (!wingInitiates && !otherInitiates) continue;
        exchanged.add(pair);

        const attacker = wingInitiates ? wing : other;
        const target = wingInitiates ? other : wing;
        addDamage(pending, calculateDamage([attacker], 'attack', [target], patrolHours, undefined, patrolAttackProfile), attacker.ownerCountryId);
        const response = wingInitiates && otherInitiates
          ? calculateDamage([target], 'attack', [attacker], patrolHours, undefined, patrolAttackProfile)
          : calculateDamage([target], 'defense', [attacker], patrolHours, undefined, airReturnFire);
        addDamage(pending, response, target.ownerCountryId);
        recordExchange(attacker, target, ctx.state.simulationTick % 10 === 0);
      }
    }
  }
  applyPendingDamage(ctx.state, pending);
  for (const [id, attacker] of hitBy) {
    const army = ctx.state.armies[id];
    if (stackUnitCount(army) > 0) continue;
    removeArmyFromAllFronts(ctx, id);
    delete ctx.state.armies[id];
    events.push({ kind: 'destroyed', attacker, defender: army.ownerCountryId, armyId: id, x: army.x, z: army.z });
  }
  return defenseFired;
}
