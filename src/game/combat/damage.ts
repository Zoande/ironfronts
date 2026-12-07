import { combatDomain, damageTransportCargo, transportStatsForGroup } from '../naval/transport';
/** Pure frontage selection, armor-pool damage, and pooled casualty application. */

import type { BattleRole, GameState } from '../game-state';
import { isAircraftTruckGroup, normalizeAircraftTrucks, type ArmyStack, type UnitGroup } from '../units/army';
import { unitType } from '../units/unit-catalog';
import type { ArmorClass, DamageProfile } from '../units/unit-types';
import { COMBAT_FRONTAGE, MIN_COMBAT_EFFECTIVENESS } from './constants';
import { stanceModifiers } from './stance';
import { supplyEffectiveness } from './supply';
import { recordCombatCasualties } from './records';

export interface GroupRef {
  readonly army: ArmyStack;
  readonly group: UnitGroup;
}

type DamageEntry = { ref: GroupRef; amount: number };

export interface PendingDamage {
  readonly army: ArmyStack;
  readonly group: UnitGroup;
  readonly countBefore: number;
  readonly byCountry: Map<number, number>;
  amount: number;
}

const ARMOR_CLASSES = ['soft', 'light', 'heavy', 'ship', 'submarine', 'aircraft'] as const;
export const groundedAircraftCombatProfile: Readonly<Record<BattleRole, DamageProfile>> = {
  attack: { soft: 2, light: 1, heavy: 1 },
  defense: { soft: 5, light: 5, heavy: 5 },
};
function groupArmor(army: ArmyStack, group: UnitGroup): ArmorClass {
  const domain = combatDomain(army);
  if (domain === 'naval' && transportStatsForGroup(army, group.typeId)) return 'ship';
  if (army.air || isAircraftTruckGroup(army, group)) return domain === 'air' ? 'aircraft' : 'soft';
  return unitType(group.typeId).armorClass;
}
function combatHp(army: ArmyStack, group: UnitGroup): number {
  const cargo = combatDomain(army) === 'naval' ? army.transport?.cargo.find(cargo => cargo.cargoTypeId === group.typeId) : undefined;
  return cargo ? cargo.shipHp.reduce((sum, hp) => sum + hp, 0) : group.hp;
}
function combatMaxHp(army: ArmyStack, group: UnitGroup): number {
  return group.count * ((combatDomain(army) === 'naval' ? transportStatsForGroup(army, group.typeId)?.maxHp : undefined) ?? unitType(group.typeId).maxHp);
}
function incomingDamageFactor(army: ArmyStack): number {
  return stanceModifiers(army.stance).damageTaken / supplyEffectiveness(army);
}

function armorHealth(armies: readonly ArmyStack[]) {
  const hp: Record<ArmorClass, number> = { soft: 0, light: 0, heavy: 0, ship: 0, submarine: 0, aircraft: 0 };
  const weightedHp = { ...hp };
  for (const army of armies) {
    const protection = incomingDamageFactor(army);
    for (const group of army.units) {
      const armor = groupArmor(army, group);
      const health = combatHp(army, group);
      hp[armor] += health;
      weightedHp[armor] += health * protection;
    }
  }
  return { hp, weightedHp };
}

export function profileFor(army: ArmyStack, role: BattleRole, group: UnitGroup): DamageProfile {
  const transport = combatDomain(army) === 'naval' ? transportStatsForGroup(army, group.typeId) : null;
  if (!transport && (isAircraftTruckGroup(army, group) || army.air?.mode === 'grounded' && army.air.refuelRemaining)) {
    return groundedAircraftCombatProfile[role];
  }
  const type = transport ?? unitType(group.typeId);
  return role === 'attack' ? type.attack : type.defense;
}

/**
 * Select the firing line that deals the most damage after coordination.
 * Every defending group remains in its armor's HP pool.
 */
export function calculateFrontageDamage(
  attackers: readonly ArmyStack[], role: BattleRole, defenders: readonly ArmyStack[], dtHours: number,
  fortification?: (army: ArmyStack) => number,
  weaponProfile?: (army: ArmyStack, group: UnitGroup) => DamageProfile,
): { damage: DamageEntry[]; frontageUsed: number; coordination: number } {
  const { hp, weightedHp } = armorHealth(defenders);
  const total = ARMOR_CLASSES.reduce((sum, armor) => sum + hp[armor], 0);
  if (total <= 0) return { damage: [], frontageUsed: 0, coordination: 1 };
  const ratio: Record<ArmorClass, number> = {
    soft: hp.soft / total, light: hp.light / total, heavy: hp.heavy / total, ship: hp.ship / total, submarine: hp.submarine / total,
    aircraft: hp.aircraft / total,
  };
  const candidates: Array<{
    profile: DamageProfile;
    health: number;
    outputFactor: number;
    typeId: string;
    armyId: string;
    ordinal: number;
    score: number;
  }> = [];
  const pooledByType = new Map<string, { hp: number; maxHp: number }>();
  for (const army of attackers) {
    for (const group of army.units) {
      const pool = pooledByType.get(group.typeId) ?? { hp: 0, maxHp: 0 };
      pool.hp += combatHp(army, group);
      pool.maxHp += combatMaxHp(army, group);
      pooledByType.set(group.typeId, pool);
    }
  }
  for (const army of attackers) {
    const outputFactor = stanceModifiers(army.stance).attackOutput * supplyEffectiveness(army) * (fortification?.(army) ?? 1);
    for (const group of army.units) {
      const pool = pooledByType.get(group.typeId)!;
      const health = pool.maxHp > 0 ? Math.max(MIN_COMBAT_EFFECTIVENESS, Math.min(1, pool.hp / pool.maxHp)) : 0;
      const profile = weaponProfile ? weaponProfile(army, group) : profileFor(army, role, group);
      const score = health * outputFactor * ARMOR_CLASSES.reduce(
        (sum, armor) => sum + (profile[armor] ?? 0) * weightedHp[armor], 0,
      ) / total;
      if (score <= 0) continue;
      for (let ordinal = 0; ordinal < Math.min(group.count, COMBAT_FRONTAGE); ordinal += 1) {
        candidates.push({ profile, health, outputFactor, typeId: group.typeId, armyId: army.id, ordinal, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score
    || a.typeId.localeCompare(b.typeId) || a.armyId.localeCompare(b.armyId)
    || a.ordinal - b.ordinal);
  const ranked = candidates.slice(0, COMBAT_FRONTAGE);
  let frontageUsed = 0;
  let cumulativeOutput = 0;
  let bestOutput = 0;
  // Several support units can improve the line together even if one cannot.
  for (const [index, unit] of ranked.entries()) {
    cumulativeOutput += unit.score;
    const size = index + 1;
    const output = cumulativeOutput / Math.sqrt(size);
    if (output > bestOutput) {
      bestOutput = output;
      frontageUsed = size;
    }
  }
  const coordination = 1 / Math.sqrt(Math.max(1, frontageUsed));
  const fire: Record<ArmorClass, number> = { soft: 0, light: 0, heavy: 0, ship: 0, submarine: 0, aircraft: 0 };
  for (const unit of ranked.slice(0, frontageUsed)) {
    for (const armor of ARMOR_CLASSES) fire[armor] += (unit.profile[armor] ?? 0) * unit.health * unit.outputFactor;
  }

  const damage: DamageEntry[] = [];
  for (const armor of ARMOR_CLASSES) {
    const classDamage = fire[armor] * coordination * ratio[armor] * Math.max(0, dtHours);
    if (classDamage <= 0 || hp[armor] <= 0) continue;
    for (const army of defenders) {
      const protectionFactor = incomingDamageFactor(army);
      for (const group of army.units) {
        if (groupArmor(army, group) !== armor) continue;
        damage.push({ ref: { army, group }, amount: classDamage * combatHp(army, group) / hp[armor] * protectionFactor });
      }
    }
  }
  return { damage, frontageUsed, coordination };
}

export function calculateDamage(
  attackers: readonly ArmyStack[], role: BattleRole, defenders: readonly ArmyStack[], dtHours: number,
  fortification?: (army: ArmyStack) => number,
  weaponProfile?: (army: ArmyStack, group: UnitGroup) => DamageProfile,
): DamageEntry[] {
  return calculateFrontageDamage(attackers, role, defenders, dtHours, fortification, weaponProfile).damage;
}

export function addDamage(
  pending: Map<string, PendingDamage>,
  entries: readonly { ref: GroupRef; amount: number }[],
  attackerId: number,
): void {
  for (const entry of entries) {
    const key = `${entry.ref.army.id}\0${entry.ref.group.typeId}`;
    let item = pending.get(key);
    if (!item) {
      item = { ...entry.ref, countBefore: entry.ref.group.count, amount: 0, byCountry: new Map() };
      pending.set(key, item);
    }
    item.amount += entry.amount;
    item.byCountry.set(attackerId, (item.byCountry.get(attackerId) ?? 0) + entry.amount);
  }
}

/** Apply a simultaneous damage map and coherently shed pooled unit counts. */
export function applyPendingDamage(state: GameState, pending: Map<string, PendingDamage>): void {
  const unnormalized = new Set<string>();
  for (const item of pending.values()) {
    const hull = transportStatsForGroup(item.army, item.group.typeId);
    if (hull) {
      const amount = combatDomain(item.army) === 'naval' ? item.amount
        : item.amount * hull.maxHp / unitType(item.group.typeId).maxHp;
      damageTransportCargo(item.army, item.group.typeId, amount); continue;
    }
    item.group.hp = Math.max(0, item.group.hp - item.amount);
    unnormalized.add(item.army.id);
  }
  for (const item of pending.values()) {
    if (!unnormalized.delete(item.army.id)) continue;
    item.army.units = item.army.units.filter((group) => {
      if (transportStatsForGroup(item.army, group.typeId)) return true;
      const maxHp = unitType(group.typeId).maxHp;
      group.count = Math.max(0, Math.min(group.count, Math.ceil(group.hp / maxHp)));
      return group.count > 0 && group.hp > 0;
    });
    normalizeAircraftTrucks(item.army);
  }
  for (const item of pending.values()) {
    const remaining = item.army.units.find(group => group.typeId === item.group.typeId)?.count ?? 0;
    recordCombatCasualties(state, item.army.ownerCountryId, item.countBefore - remaining, item.byCountry);
  }
  pending.clear();
}
