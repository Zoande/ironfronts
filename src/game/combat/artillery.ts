import type { SimContext } from '../sim-context';
import type { ArmyStack } from '../units/army';
import { ensureArmyRuntimeState, stackUnitCount } from '../units/army';
import { unitType } from '../units/unit-catalog';
import { computeArmyVisibility } from '../visibility';
import type { GameState } from '../game-state';
import { areHostile } from '../diplomacy/treaty-effects';
import { wrappedDistance } from '../geometry';
import { addDamage, applyPendingDamage, calculateDamage, type GroupRef, type PendingDamage } from './damage';
import { removeArmyFromAllFronts } from './fronts';
import type { CombatEvent } from './events';
import { allowsCombatInitiation, revealFiringArmy } from './targeting';
import { combatDomain, transportStatsForGroup } from '../naval/transport';
import { isAirborne } from '../air/state';
import { isSubmerged } from '../naval/navigation';

/** Damage from the latest ranged volley, discarded when combat steps again. */
const landArtilleryFire = new WeakMap<ArmyStack, { targetArmyId: string; outgoingDamagePerGameHour: number }>();

export function activeLandArtilleryFire(state: GameState, army: ArmyStack) {
  const fire = landArtilleryFire.get(army);
  if (!fire || army.upgrade || army.navalCombatTargetArmyId
    || ((army.status !== 'idle' || army.order) && !army.order?.wait)
    || army.artillery?.targetArmyId !== fire.targetArmyId) return undefined;
  const target = state.armies[fire.targetArmyId];
  return target && !target.retreat?.protected && areHostile(state, army.ownerCountryId, target.ownerCountryId)
    ? fire : undefined;
}

function artilleryDamage(
  army: ArmyStack, target: ArmyStack, dtHours: number, distance: number,
): Array<{ ref: GroupRef; amount: number }> {
  const artilleryOnly: ArmyStack = {
    ...army,
    units: army.units.filter(group => {
      const type = unitType(group.typeId);
      return !transportStatsForGroup(army, group.typeId) && type.engagementRange > 0 && type.engagementRange >= distance
        && (type.baseId !== 'cruiser' || !isSubmerged(target));
    }),
  };
  return calculateDamage([artilleryOnly], 'attack', [target], dtHours, undefined, (shooter, group) => {
    const transport = combatDomain(shooter) === 'naval' ? transportStatsForGroup(shooter, group.typeId) : null;
    if (transport) return transport.attack;
    const type = unitType(group.typeId);
    return type.baseId === 'cruiser' ? { ...type.attack, submarine: 0 } : type.attack;
  });
}

export function stepArtillery(
  session: SimContext, dtHours: number, events: CombatEvent[], closeFired: ReadonlySet<string> = new Set(),
  combatants?: Set<string>,
): void {
  const armies = Object.values(session.state.armies);
  const pending = new Map<string, PendingDamage>();
  const countries = new Map<string, number>();
  const visibilityByCountry = new Map<number, ReturnType<typeof computeArmyVisibility>>();
  for (const army of armies) {
    landArtilleryFire.delete(army);
    ensureArmyRuntimeState(army);
    if (army.upgrade || army.air || closeFired.has(army.id)) continue;
    const waiting = army.order?.wait;
    if (!waiting && (army.order || (army.status !== 'idle' && army.status !== 'atSea'))) continue;
    const artillery = army.units.filter(group => !transportStatsForGroup(army, group.typeId)
      && unitType(group.typeId).engagementRange > 0);
    if (artillery.length === 0) continue;
    const range = Math.max(...artillery.map((group) => unitType(group.typeId).engagementRange));
    const visibility = visibilityByCountry.get(army.ownerCountryId)
      ?? computeArmyVisibility(session.state, session.world, army.ownerCountryId);
    visibilityByCountry.set(army.ownerCountryId, visibility);
    const manualId = army.artillery!.manualTarget ? army.artillery!.targetArmyId : null;
    let target: ArmyStack | undefined;
    let nearest = Infinity;
    for (const candidate of armies) {
      if (isAirborne(candidate) || candidate.ownerCountryId === army.ownerCountryId || candidate.retreat?.protected
        || !areHostile(session.state, army.ownerCountryId, candidate.ownerCountryId)
        || visibility.get(candidate.id) === 'hidden' || !allowsCombatInitiation(session, army, candidate)) continue;
      const distance = wrappedDistance(army.x, army.z, candidate.x, candidate.z, session.world.width);
      if (distance > range) continue;
      if (isSubmerged(candidate) && !artillery.some(group => {
        const type = unitType(group.typeId);
        return type.baseId !== 'cruiser' && type.engagementRange >= distance;
      })) continue;
      if (candidate.id === manualId) {
        target = candidate;
        nearest = distance;
        break;
      }
      if (!target || distance < nearest || (distance === nearest && candidate.id < target.id)) {
        target = candidate;
        nearest = distance;
      }
    }
    army.artillery!.manualTarget = Boolean(target && target.id === manualId);
    army.artillery!.targetArmyId = target?.id ?? null;
    if (!target) continue;
    const damage = artilleryDamage(army, target, dtHours, nearest);
    if (damage.length) {
      combatants?.add(army.id);
      combatants?.add(target.id);
    }
    addDamage(pending, damage, army.ownerCountryId);
    if (dtHours > 0 && combatDomain(army) === 'land') {
      landArtilleryFire.set(army, {
        targetArmyId: target.id,
        outgoingDamagePerGameHour: damage.reduce((total, entry) => total + entry.amount, 0) / dtHours,
      });
    }
    revealFiringArmy(session, army);
    countries.set(target.id, army.ownerCountryId);
    // Damage is continuous. The event is a presentation pulse only, sampled at
    // one real-time Hz so effects do not flood the client or event gateway.
    if (session.state.simulationTick % 10 === 0) {
      events.push({
        kind: 'bombardment', attacker: army.ownerCountryId, defender: target.ownerCountryId,
        armyId: army.id, targetArmyId: target.id, x: target.x, z: target.z,
      });
    }
  }
  applyPendingDamage(session.state, pending);
  for (const target of armies) {
    if (stackUnitCount(target) > 0) continue;
    removeArmyFromAllFronts(session, target.id);
    delete session.state.armies[target.id];
    events.push({ kind: 'destroyed', attacker: countries.get(target.id) ?? 0, defender: target.ownerCountryId,
      armyId: target.id, x: target.x, z: target.z });
  }
}

