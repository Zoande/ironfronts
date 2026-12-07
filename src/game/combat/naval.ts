/** Ship duels and very short-range coastal combat use the common five-class damage model. */
import type { SimContext } from '../sim-context';
import { isNativeNavy, type ArmyStack } from '../units/army';
import { combatDomain } from '../naval/transport';
import { fleetAttackRange } from '../naval/navigation';
import { areHostile } from '../diplomacy/treaty-effects';
import { wrappedDistance } from '../geometry';
import { computeArmyVisibility } from '../visibility';
import { NAVAL_CONTACT_RADIUS } from './constants';
import { mayInitiateCombat, revealFiringArmy } from './targeting';
import { addDamage, applyPendingDamage, calculateDamage, type PendingDamage } from './damage';
import type { CombatEvent } from './events';
import { fortDefenseMultiplier } from './forts';
import { isAirborne } from '../air/state';
import { SpatialIndex } from '../spatial-index';

export function stepNavalCombat(
  ctx: SimContext, dtHours: number, events: CombatEvent[], combatants?: Set<string>, airDefenseFired?: ReadonlySet<string>,
): Set<string> {
  const armies = Object.values(ctx.state.armies);
  for (const army of armies) army.navalCombatTargetArmyId = null;
  const naval = new Set(armies.filter(army => combatDomain(army) === 'naval'));
  if (!naval.size) return new Set();
  const surface = new SpatialIndex(armies.filter(army => !isAirborne(army)), ctx.world.width);
  const ships = new SpatialIndex(naval, ctx.world.width);
  const targets = new Map<ArmyStack, ArmyStack>();
  const manualBombardments = new Set<ArmyStack>();
  const candidates = (army: ArmyStack): ArmyStack[] => (naval.has(army) ? surface : ships)
    .query(army.x, army.z, NAVAL_CONTACT_RADIUS).filter((other) => other !== army
    && areHostile(ctx.state, army.ownerCountryId, other.ownerCountryId)
    && !other.retreat?.protected && !army.retreat?.protected
    && army.status !== 'embarking' && other.status !== 'embarking'
    && !army.battleFrontIds?.length && !other.battleFrontIds?.length
    && wrappedDistance(army.x, army.z, other.x, other.z, ctx.world.width) <= NAVAL_CONTACT_RADIUS)
    .sort((a, b) => Number(b.id === army.navalTargetArmyId) - Number(a.id === army.navalTargetArmyId)
      || wrappedDistance(army.x, army.z, a.x, a.z, ctx.world.width) - wrappedDistance(army.x, army.z, b.x, b.z, ctx.world.width)
      || a.id.localeCompare(b.id));
  for (const army of armies) {
    if (army.upgrade || isAirborne(army) || airDefenseFired?.has(army.id)) continue;
    const manual = army.artillery?.manualTarget && army.artillery.targetArmyId
      ? ctx.state.armies[army.artillery.targetArmyId] : undefined;
    if (manual && !army.order && !army.retreat?.protected && !manual.retreat?.protected
      && (army.status === 'atSea' || army.status === 'idle') && isNativeNavy(army)
      && !isAirborne(manual) && areHostile(ctx.state, army.ownerCountryId, manual.ownerCountryId)) {
      const distance = wrappedDistance(army.x, army.z, manual.x, manual.z, ctx.world.width);
      if (distance > NAVAL_CONTACT_RADIUS && distance <= fleetAttackRange(army, manual)
        && computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId).get(manual.id) !== 'hidden') {
        // The ranged pass will fire the ordered salvo, even when another enemy has closed in.
        manualBombardments.add(army);
        continue;
      }
    }
    const target = candidates(army).find((other) => mayInitiateCombat(ctx, army, other));
    if (target) targets.set(army, target);
  }
  // A formation under attack returns fire, including a submarine ordered to hold.
  for (const [army, target] of [...targets]) {
    if (!targets.has(target) && !target.upgrade && !manualBombardments.has(target) && !airDefenseFired?.has(target.id)) {
      targets.set(target, army);
    }
  }
  const pending = new Map<string, PendingDamage>();
  const fired = new Set<string>();
  for (const [army, target] of targets) {
    const role = army.order?.intent === 'attack' || army.navalTargetArmyId === target.id ? 'attack' : 'defense';
    const damage = calculateDamage([army], role, [target], dtHours,
      role === 'defense' ? (defender) => fortDefenseMultiplier(ctx, defender) : undefined);
    if (!damage.some((entry) => entry.amount > 0)) continue;
    combatants?.add(army.id);
    combatants?.add(target.id);
    army.navalCombatTargetArmyId = target.id;
    addDamage(pending, damage, army.ownerCountryId);
    revealFiringArmy(ctx, army);
    fired.add(army.id);
    if (ctx.state.simulationTick % 10 === 0) events.push({ kind: 'bombardment', attacker: army.ownerCountryId,
      defender: target.ownerCountryId, armyId: army.id, targetArmyId: target.id, x: target.x, z: target.z });
  }
  applyPendingDamage(ctx.state, pending);
  return fired;
}
