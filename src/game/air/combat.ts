import type { SimContext } from '../sim-context';
import type { ArmyStack, UnitGroup } from '../units/army';
import { stackUnitCount } from '../units/army';
import { unitType } from '../units/unit-catalog';
import { wrappedDistance } from '../geometry';
import { activeTransportStats, combatDomain } from '../naval/transport';
import { addDamage, applyPendingDamage, calculateDamage, type PendingDamage } from '../combat/damage';
import { removeArmyFromAllFronts } from '../combat/fronts';
import { revealFiringArmy } from '../combat/targeting';
import type { CombatEvent } from '../combat/events';
import { airAttackTarget, returnFlight } from './operations';
import { isAirborne, AIR_ENGAGEMENT_RADIUS } from './state';

export function airReturnFire(army: ArmyStack, group: UnitGroup) {
  const type = unitType(group.typeId);
  if (isAirborne(army)) return type.defense;
  const transport = combatDomain(army) === 'naval' ? activeTransportStats(army) : null;
  return { soft: 0, light: 0, heavy: 0, aircraft: transport?.airDefense ?? (army.air ? 1 : type.airDefense ?? 0) };
}

export function stepAerialCombat(ctx: SimContext, dt: number, events: CombatEvent[], combatants?: Set<string>): void {
  if (dt <= 0) return;
  const attackers = Object.values(ctx.state.armies).filter(army => isAirborne(army) && army.air?.mission?.kind === 'attack');
  if (!attackers.length) return;
  const pending = new Map<string, PendingDamage>();
  const completed = new Set<string>();
  const hitBy = new Map<string, number>();
  const targets = new Map<string, ArmyStack>();
  for (const attacker of attackers) {
    const mission = attacker.air!.mission!;
    if (mission.kind !== 'attack') continue;
    const target = airAttackTarget(ctx, attacker, mission.targetArmyId);
    if (target && wrappedDistance(attacker.x, attacker.z, target.x, target.z, ctx.world.width) <= AIR_ENGAGEMENT_RADIUS + 1e-6) {
      targets.set(attacker.id, target);
    }
  }
  for (const attacker of attackers) {
    const target = targets.get(attacker.id);
    if (!target || completed.has(attacker.id)) continue;
    const reciprocal = targets.get(target.id) === attacker;
    addDamage(pending, calculateDamage([attacker], 'attack', [target], 1), attacker.ownerCountryId);
    addDamage(pending, calculateDamage([target], reciprocal ? 'attack' : 'defense', [attacker], 1,
      undefined, reciprocal ? undefined : airReturnFire), target.ownerCountryId);
    for (const wing of reciprocal ? [attacker, target] : [attacker]) {
      const mission = wing.air!.mission!;
      if (mission.kind !== 'attack') continue;
      if (mission.repeat) wing.air!.queued = mission;
      returnFlight(wing);
      completed.add(wing.id);
    }
    combatants?.add(attacker.id);
    combatants?.add(target.id);
    revealFiringArmy(ctx, target);
    hitBy.set(attacker.id, target.ownerCountryId);
    hitBy.set(target.id, attacker.ownerCountryId);
    events.push({ kind: 'bombardment', attacker: attacker.ownerCountryId, defender: target.ownerCountryId,
      armyId: attacker.id, targetArmyId: target.id, x: target.x, z: target.z });
  }
  applyPendingDamage(ctx.state, pending);
  for (const [id, attacker] of hitBy) {
    const army = ctx.state.armies[id];
    if (stackUnitCount(army) > 0) continue;
    removeArmyFromAllFronts(ctx, id);
    delete ctx.state.armies[id];
    events.push({ kind: 'destroyed', attacker, defender: army.ownerCountryId, armyId: id, x: army.x, z: army.z });
  }
}
