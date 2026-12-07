import { combatTimeHours } from './session/time';
import { stepNavalCombat } from './combat/naval';
/** Authoritative combat phase; subsystems share stable front membership. */
import type { SimContext } from './sim-context';
import type { BattleFrontState, BattleRole } from './game-state';
import { stackUnitCount, type ArmyStack } from './units/army';
import { addDamage, applyPendingDamage, calculateDamage, calculateFrontageDamage, type GroupRef, type PendingDamage } from './combat/damage';
import { initializeState, detectEngagements, sideArmies, removeArmyFromAllFronts, cleanupFronts } from './combat/fronts';
import {
  COMBAT_FRONTAGE, DEVASTATED_DEFENDER_STRENGTH_MULTIPLIER,
} from './combat/constants';
import { autoRetreat } from './combat/retreat';
import { stepArtillery } from './combat/artillery';
import { terrainDefenseMultiplier } from './combat/terrain';
import { stanceModifiers } from './combat/stance';
import { supplyEffectiveness } from './combat/supply';
import type { CombatEvent } from './combat/events';
import { areHostile } from './diplomacy/treaty-effects';
import { fortDefenseMultiplier } from './combat/forts';
import { stepAerialCombat } from './air/combat';
export type { CombatEvent } from './combat/events';
export { COMBAT_FRONTAGE } from './combat/constants';
export { stepCapture, type CaptureEvent } from './combat/capture';
export { legalRetreatPaths, issueManualRetreat } from './combat/retreat';

function isDevastated(session: Pick<SimContext, 'state'>, provinceId: number | null): boolean {
  return provinceId !== null
    && (session.state.provinceDevastation?.[provinceId] ?? 0) > combatTimeHours(session.state.clock);
}

export interface CombatRateModifiers {
  readonly frontageUsed: number;
  readonly frontageLimit: number;
  readonly coordination: number;
  readonly stanceOutput: number;
  readonly supply: number;
  /** Defensive-stance and supply multiplier on damage received. */
  readonly protection: number;
  readonly terrain: number;
  readonly devastation: number;
  readonly fortification: number;
}

export interface FrontDamageRates {
  readonly sideAToB: ReadonlyArray<{ ref: GroupRef; amount: number }>;
  readonly sideBToA: ReadonlyArray<{ ref: GroupRef; amount: number }>;
  readonly sideAOutgoingPerGameHour: number;
  readonly sideBOutgoingPerGameHour: number;
  readonly sideAModifiers: CombatRateModifiers;
  readonly sideBModifiers: CombatRateModifiers;
}

function weightedAverage(armies: readonly ArmyStack[], value: (army: ArmyStack) => number): number {
  let total = 0;
  let weight = 0;
  for (const army of armies) {
    const units = stackUnitCount(army);
    total += value(army) * units;
    weight += units;
  }
  return weight > 0 ? total / weight : 1;
}

function rateModifiers(
  session: Pick<SimContext, 'state' | 'world'>,
  front: BattleFrontState,
  armies: readonly ArmyStack[],
  role: BattleRole,
  { frontageUsed, coordination }: Pick<CombatRateModifiers, 'frontageUsed' | 'coordination'>,
  fortification?: (army: ArmyStack) => number,
): CombatRateModifiers {
  const supply = supplyEffectiveness;
  return {
    frontageUsed,
    frontageLimit: COMBAT_FRONTAGE,
    coordination,
    stanceOutput: weightedAverage(armies, (army) => stanceModifiers(army.stance).attackOutput),
    supply: weightedAverage(armies, supply),
    protection: weightedAverage(armies, (army) => stanceModifiers(army.stance).damageTaken / supply(army)),
    terrain: role === 'defense' ? terrainDefenseMultiplier(session.world, front.x, front.z) : 1,
    fortification: fortification ? weightedAverage(armies, fortification) : 1,
    devastation: role === 'defense' && isDevastated(session, front.provinceId)
      ? DEVASTATED_DEFENDER_STRENGTH_MULTIPLIER : 1,
  };
}

function scaledDamage(
  damage: Array<{ ref: GroupRef; amount: number }>, multiplier: number,
): Array<{ ref: GroupRef; amount: number }> {
  return multiplier === 1 ? damage : damage.map(({ ref, amount }) => ({ ref, amount: amount * multiplier }));
}

/** The exact pre-damage front calculation shared by simulation and player projection. */
export function calculateFrontDamageRates(
  session: Pick<SimContext, 'state' | 'world'>,
  front: BattleFrontState,
  dtHours = 1,
): FrontDamageRates {
  const a = sideArmies(session, front.sideA);
  const b = sideArmies(session, front.sideB);
  const devastationMultiplier = isDevastated(session, front.provinceId)
    ? DEVASTATED_DEFENDER_STRENGTH_MULTIPLIER : 1;
  const terrainMultiplier = terrainDefenseMultiplier(session.world, front.x, front.z);
  const fortification = (army: ArmyStack): number => fortDefenseMultiplier(session, army);
  const fortificationA = front.sideA.role === 'defense' ? fortification : undefined;
  const fortificationB = front.sideB.role === 'defense' ? fortification : undefined;
  const fireA = calculateFrontageDamage(a, front.sideA.role, b, dtHours, fortificationA);
  const fireB = calculateFrontageDamage(b, front.sideB.role, a, dtHours, fortificationB);
  const sideAToB = scaledDamage(
    fireA.damage,
    (front.sideA.role === 'defense' ? devastationMultiplier : 1)
      * (front.sideB.role === 'defense' ? terrainMultiplier : 1),
  );
  const sideBToA = scaledDamage(
    fireB.damage,
    (front.sideB.role === 'defense' ? devastationMultiplier : 1)
      * (front.sideA.role === 'defense' ? terrainMultiplier : 1),
  );
  const total = (entries: ReadonlyArray<{ amount: number }>): number => entries.reduce(
    (sum, entry) => sum + entry.amount, 0,
  );
  const perGameHour = dtHours > 0 ? 1 / dtHours : 0;
  return {
    sideAToB,
    sideBToA,
    sideAOutgoingPerGameHour: total(sideAToB) * perGameHour,
    sideBOutgoingPerGameHour: total(sideBToA) * perGameHour,
    sideAModifiers: rateModifiers(session, front, a, front.sideA.role, fireA, fortificationA),
    sideBModifiers: rateModifiers(session, front, b, front.sideB.role, fireB, fortificationB),
  };
}

/** Detach a stack from every combat front and remove it from authoritative state. */
export function destroyArmy(session: SimContext, armyId: string): void {
  removeArmyFromAllFronts(session, armyId);
  delete session.state.armies[armyId];
}

/** One fixed authoritative combat pass. All fronts use one pre-damage snapshot. */
export function stepCombat(
  session: SimContext, dtHours: number, contactTimes?: ReadonlyMap<string, number>, combatants?: Set<string>,
): CombatEvent[] {
  initializeState(session);
  const events: CombatEvent[] = [];
  const readyGroundedAircraft = new Set(Object.values(session.state.armies)
    .filter(army => army.air?.mode === 'grounded' && !army.air.refuelRemaining && !army.battleFrontIds?.length)
    .map(army => army.id));
  const joinedAt = detectEngagements(session, events, contactTimes);
  const pending = new Map<string, PendingDamage>();
  for (const id of readyGroundedAircraft) {
    const aircraft = session.state.armies[id];
    if (!aircraft?.battleFrontIds?.length) continue;
    const front = aircraft.battleFrontIds.map(frontId => session.state.battleFronts[frontId]).find(Boolean);
    if (!front) continue;
    const enemies = sideArmies(session, front.sideA.countryId === aircraft.ownerCountryId ? front.sideB : front.sideA);
    addDamage(pending, calculateDamage([aircraft], 'attack', enemies, 1), aircraft.ownerCountryId);
    aircraft.air!.mode = 'truck';
  }
  const activeFronts = Object.values(session.state.battleFronts)
    .filter(front => areHostile(session.state, front.sideA.countryId, front.sideB.countryId));
  for (const front of activeFronts) {
    const times = joinedAt.get(front.id)!;
    if (combatants) for (const id of times.keys()) combatants.add(id);
    const boundaries = [...new Set([0, dtHours, ...[...times.values()].map((at) => Math.min(dtHours, at))])].sort((a,b) => a-b);
    for (let i=1; i<boundaries.length; i++) {
      const start = boundaries[i-1], hours = boundaries[i]-start;
      const active = { ...front,
        sideA:{...front.sideA,armyIds:front.sideA.armyIds.filter((id) => (times.get(id) ?? 0) <= start)},
        sideB:{...front.sideB,armyIds:front.sideB.armyIds.filter((id) => (times.get(id) ?? 0) <= start)} };
      const damage = calculateFrontDamageRates(session, active, hours);
      addDamage(pending, damage.sideAToB, front.sideA.countryId);
      addDamage(pending, damage.sideBToA, front.sideB.countryId);
    }
  }
  applyPendingDamage(session.state, pending);
  const airDefenseFired = stepAerialCombat(session, dtHours, events, combatants);
  const navalFired = stepNavalCombat(session, dtHours, events, combatants, airDefenseFired);
  for (const id of airDefenseFired) navalFired.add(id);
  if (session.state.simulationTick % 10 === 0) {
    for (const front of activeFronts) {
      events.push({
        kind: 'combatPulse', attacker: front.sideA.countryId, defender: front.sideB.countryId,
        battleId: front.battleId, frontId: front.id, x: front.x, z: front.z,
      });
    }
  }
  for (const army of Object.values(session.state.armies)) {
    if (stackUnitCount(army) > 0) continue;
    const front = army.battleFrontIds?.map((id) => session.state.battleFronts[id]).find(Boolean);
    const attacker = front
      ? (front.sideA.countryId === army.ownerCountryId ? front.sideB.countryId : front.sideA.countryId)
      : 0;
    events.push({
      kind: 'destroyed', attacker, defender: army.ownerCountryId, armyId: army.id,
      x: army.x, z: army.z, battleId: front?.battleId, frontId: front?.id,
    });
    destroyArmy(session, army.id);
  }
  for (const front of activeFronts) {
    if (!session.state.battleFronts[front.id]) continue;
    if (autoRetreat(session, front, front.sideA)) {
      events.push({
        kind: 'retreat', attacker: front.sideB.countryId, defender: front.sideA.countryId,
        x: front.x, z: front.z, battleId: front.battleId, frontId: front.id,
      });
    }
    if (session.state.battleFronts[front.id] && autoRetreat(session, front, front.sideB)) {
      events.push({
        kind: 'retreat', attacker: front.sideA.countryId, defender: front.sideB.countryId,
        x: front.x, z: front.z, battleId: front.battleId, frontId: front.id,
      });
    }
  }
  stepArtillery(session, dtHours, events, navalFired, combatants);
  cleanupFronts(session, events);
  return events;
}
