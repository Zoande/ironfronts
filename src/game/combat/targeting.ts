import { combatTimeHours } from '../session/time';
import type { SimContext } from '../sim-context';
import type { ArmyStack } from '../units/army';
import { armyCamouflageLevel } from '../units/army';
import { detectsCamouflage } from '../visibility';
import { fortCamouflageLevel } from './forts';
import { wrappedDistance } from '../geometry';
import { LAND_CONTACT_RADIUS, PROVINCE_CAPTURE_RADIUS } from './constants';

type CombatContext = Pick<SimContext, 'state' | 'world'>;

export function orderedProvinceAttack(army: ArmyStack): number | undefined {
  const order = army.order ?? army.suspendedOrder;
  if (order?.intent === 'attack' && order.target?.kind === 'province') return order.target.provinceId;
}

/** A fully camouflaged formation can hold an ambush or attack its designated objective. */
export function allowsCombatInitiation(
  ctx: CombatContext, army: ArmyStack, target: ArmyStack, targetPosition: { x: number; z: number } = target,
): boolean {
  if (!armyCamouflageLevel(army)) return true;
  const order = army.order ?? army.suspendedOrder;
  if (order?.intent === 'attack') {
    const objectiveTarget = order.target;
    if (objectiveTarget?.kind === 'army') return objectiveTarget.armyId === target.id;
    if (objectiveTarget?.kind !== 'province') return false;
    const objective = objectiveTarget.x !== undefined && objectiveTarget.z !== undefined
      ? [objectiveTarget.x, objectiveTarget.z] as const
      : ctx.world.provinces.find(({ id }) => id === objectiveTarget.provinceId)?.center;
    return Boolean(objective && wrappedDistance(targetPosition.x, targetPosition.z, ...objective, ctx.world.width)
      <= LAND_CONTACT_RADIUS + PROVINCE_CAPTURE_RADIUS);
  }
  const mission = army.air?.mission;
  const selectedArmy = (mission?.kind === 'attack' ? mission.targetArmyId : undefined)
    ?? army.navalTargetArmyId ?? army.airDefenseTargetArmyId
    ?? (army.artillery?.manualTarget ? army.artillery.targetArmyId : undefined);
  if (selectedArmy) return selectedArmy === target.id;
  if (army.order?.wait) return true;
  return !army.order && army.status !== 'moving' && army.status !== 'retreating';
}

export function mayInitiateCombat(
  ctx: CombatContext, army: ArmyStack, target: ArmyStack,
  moved?: Pick<ArmyStack, 'id' | 'x' | 'z'>,
): boolean {
  if (!allowsCombatInitiation(ctx, army, target, moved?.id === target.id ? moved : target)) return false;
  const requiredReveal = armyCamouflageLevel(target);
  return requiredReveal === 0 || !ctx.state.fogOfWar
    || (target.revealedUntilHours ?? 0) > combatTimeHours(ctx.state.clock)
    || detectsCamouflage(ctx.state, ctx.world, army.ownerCountryId, target, requiredReveal, moved);
}

export function mayFightOnContact(
  ctx: CombatContext, a: ArmyStack, b: ArmyStack, moved?: Pick<ArmyStack, 'id' | 'x' | 'z'>,
): boolean {
  return mayInitiateCombat(ctx, a, b, moved) || mayInitiateCombat(ctx, b, a, moved);
}

export function revealFiringArmy(ctx: CombatContext, army: ArmyStack): void {
  if (armyCamouflageLevel(army) || fortCamouflageLevel(ctx, army)) {
    army.revealedUntilHours = combatTimeHours(ctx.state.clock) + 1;
  }
}
