/**
 * Player-facing projection of the authoritative state (fog of war / multiplayer
 * anti-cheat).
 *
 *   FullGameState ──projectFor(viewerCountryId)──▶ information the viewer may know
 *
 * Today this is consumed locally by `main.ts` so the HUD never reads a secret
 * field straight off `GameState`. The same projection is what a future server
 * would run before sending a per-player delta, so it lives in the browser-free
 * game layer and takes only plain state + world facts.
 *
 * Rules:
 *   own army         → full composition, orders, speed.
 *   VISIBLE foreign  → detected groups and their composition, no orders.
 *   CONTACT foreign  → position + owner only; composition withheld.
 *   HIDDEN foreign   → not projected at all (returns null / absent).
 *   resource node    → own-controlled always; foreign only inside friendly
 *                      vision; everything when fog is off.
 */

import { computeArmyIntelligence, computeArmyVisibility, type ArmyIntelligence, type ContactLevel } from './visibility';
import type { GameState } from './game-state';
import type { WorldData } from './world-data';
import type { ArmyStack, ArmyStatus, ArmyStance } from './units/army';
import {
  isAircraftTruckGroup, isNativeNavy, stackBaseSpeed, stackHp, stackMaxHp, stackUnitCount,
} from './units/army';
import { unitType } from './units/unit-catalog';
import { calculateFrontDamageRates, type CombatRateModifiers } from './combat';
import { armySupplyPlan, supplyEffectiveness, supplyRefillMultiplier, supplyShortfalls } from './combat/supply';
import { armyParticipatesInFront } from './combat/membership';
import { activeLandArtilleryFire } from './combat/artillery';
import { NAVAL_CONTACT_RADIUS } from './combat/constants';
import {
  activeTransportStats, combatDomain, fleetBaseSpeed, transportHealthFraction, transportHp,
  transportMaxHp, transportShipCount, transportStatsForGroup,
} from './naval/transport';
import type { DamageProfile } from './units/unit-types';
import { airMissionDestination, aircraftRadius } from './air/operations';
import { provinceById } from './air/bases';
import { profileFor } from './combat/damage';
import { airReturnFire } from './air/combat';
import { sharesVision } from './diplomacy/treaty-effects';

export interface ProjectedGroup {
  readonly typeId: string;
  readonly count: number;
  readonly truck?: true;
  /** 0..1 average condition of the surviving units in this group. */
  readonly health: number;
}

export interface PlayerArmyView {
  readonly id: string;
  /** The stack's own name with full access; otherwise a generic label. */
  readonly name: string;
  readonly ownerCountryId: number;
  readonly ownerName: string;
  readonly ownerColor: string;
  readonly x: number;
  readonly z: number;
  readonly own: boolean;
  /** 'visible' or 'contact' — never 'hidden' (those don't project). */
  readonly contact: Exclude<ContactLevel, 'hidden'>;
  /** Number of detectable troop types when the composition is still unknown. */
  readonly contactTypeCount?: number;
  readonly air?: {
    readonly homeProvinceId?: number;
    readonly homeName?: string;
    readonly home?: { x: number; z: number };
    readonly radius: number;
    readonly mission?: string;
    readonly pendingMission?: import('./air/state').AirMission;
    readonly pendingGroundOrder?: { readonly x: number; readonly z: number };
    readonly patrolCenter?: { x: number; z: number };
    readonly repeat?: boolean;
    readonly refuelRemaining?: number;
    readonly refuelTotal?: number;
    readonly lastError?: string;
  };
  /** Real status for own/visible armies; 'unknown' at contact range. */
  readonly status: ArmyStatus | 'unknown';
  /** Current road-graph node — own armies only. Lets the client tell whether the
   *  stack is on a deposit's access node before offering Extract. */
  readonly graphNodeId?: number;
  /** Composition, only when own or fully visible; null at contact range. */
  readonly composition: {
    readonly unitCount: number;
    readonly health: number;
    readonly hp: number;
    readonly maxHp: number;
    /** Combat posture — see units/army.ts ArmyStance. */
    readonly stance: ArmyStance;
    /** Within reach of the owner's own territory — see combat/supply.ts. */
    readonly inSupply: boolean;
    readonly speed: number;
    readonly groups: readonly ProjectedGroup[];
    readonly domain: ReturnType<typeof combatDomain>;
    readonly airMode?: import('./air/state').AircraftMode;
    readonly airDefensePerPass?: number;
    readonly antiAirRange?: number;
    readonly combatProfile?: { readonly attack: DamageProfile; readonly defense: DamageProfile };
    readonly transport?: {
      readonly kind: 'transport'; readonly level: number; readonly shipCount: number;
      readonly hp: number; readonly maxHp: number; readonly health: number;
      readonly cargo: ReadonlyArray<{ readonly typeId: string; readonly shipCount: number; readonly health: number }>;
    } | null;
  } | null;
  /** Destination of the active move order — own armies only. */
  readonly moveOrder: { readonly x: number; readonly z: number } | null;
  /** Authoritative road-graph route for an own army's active order, world-space
   *  points from the army's position to the destination. Server projection fills
   *  it (it owns the graph); [] here. */
  readonly moveRoute?: ReadonlyArray<{ readonly x: number; readonly z: number }>;
  readonly moveRoadRoute?: ReadonlyArray<{
    readonly edgeId: number; readonly from: number; readonly to: number;
    readonly startDistance: number; readonly endDistance?: number;
  }>;
  readonly moveIntent?: 'move' | 'attack';
  /** Current visible movement leg. The client can animate continuously toward
   * this point for the remaining wall-clock duration instead of tweening
   * between sparse position snapshots. */
  readonly motion?: {
    readonly targetX: number;
    readonly targetZ: number;
    readonly durationMs: number;
  };
  readonly supply?: {
    readonly capacity: number;
    readonly current: number;
    readonly connected: boolean;
    readonly refillMultiplier: number;
    readonly shortfalls: ReadonlyArray<'funds' | 'food' | 'metal' | 'oil'>;
    readonly effectiveness: number;
    readonly depletionPerHour: number;
  };
  readonly suspendedOrder?: { readonly x: number; readonly z: number; readonly intent: 'move' | 'attack' } | null;
  readonly battleFronts?: ReadonlyArray<{
    id: string;
    directionNodeId: number;
    role: 'attack' | 'defense';
    friendlyHp: number;
    friendlyBaselineHp: number;
    enemyHp: number;
    enemyBaselineHp: number;
    reinforcementCount: number;
    outgoingDamagePerGameHour: number;
    incomingDamagePerGameHour: number;
    friendlyCasualties: number;
    enemyCasualties: number;
    estimatedGameHours: number | null;
    estimatedRealSeconds: number | null;
    friendlyModifiers: CombatRateModifiers;
    enemyModifiers: CombatRateModifiers;
  }>;
  readonly legalRetreatExits?: ReadonlyArray<{
    firstNodeId: number; destinationProvinceId: number; x: number; z: number;
    readonly bearing?: string;
  }>;
  readonly artillery?: {
    range: number;
    targetArmyId: string | null;
    manualTarget: boolean;
    outgoingDamagePerGameHour?: number;
  } | null;
}

function groupHealthFraction(typeId: string, count: number, hp: number): number {
  if (count <= 0) return 0;
  return Math.min(1, hp / (count * unitType(typeId).maxHp));
}

function contactTypeCount(army: ArmyStack): number {
  const hasConvoy = combatDomain(army) === 'naval' && Boolean(army.transport);
  const types = new Set(army.units.filter(group => group.count > 0 && group.hp > 0)
    .map(group => hasConvoy && transportStatsForGroup(army, group.typeId) ? 'transport' : unitType(group.typeId).baseId));
  return types.size;
}

function composition(army: ArmyStack): PlayerArmyView['composition'] {
  const domain = combatDomain(army);
  const transport = domain === 'naval' ? army.transport : null;
  const stats = transport ? activeTransportStats(army) : null;
  const count = stackUnitCount(army);
  const ships = transport ? army.units.filter(group => !transportStatsForGroup(army, group.typeId)) : [];
  const hp = transport ? transportHp(transport) + ships.reduce((total, group) => total + group.hp, 0) : stackHp(army);
  const maxHp = transport ? transportMaxHp(transport)
    + ships.reduce((total, group) => total + unitType(group.typeId).maxHp * group.count, 0) : stackMaxHp(army);
  const surfaceAircraft = domain === 'land' && (army.air || army.units.some(group => isAircraftTruckGroup(army, group)));
  const convoyProfile = stats && !ships.length ? { attack: stats.attack, defense: stats.defense } : undefined;
  const manifestProfile = convoyProfile ?? (surfaceAircraft || transport ? army.units.reduce((profile, group) => {
    for (const role of ['attack', 'defense'] as const) {
      const damage = profileFor(army, role, group);
      for (const key of ['soft', 'light', 'heavy', 'ship', 'submarine', 'aircraft'] as const) {
        profile[role][key] += (damage[key] ?? 0) * group.count / count;
      }
    }
    return profile;
  }, { attack: { soft: 0, light: 0, heavy: 0, ship: 0, submarine: 0, aircraft: 0 },
    defense: { soft: 0, light: 0, heavy: 0, ship: 0, submarine: 0, aircraft: 0 } }) : undefined);
  return {
    unitCount: count,
    health: maxHp > 0 ? Math.min(1, hp / maxHp) : 0,
    hp, maxHp,
    stance: army.stance ?? 'attack-defend',
    inSupply: army.inSupply ?? true,
    speed: Math.round((domain === 'naval' ? fleetBaseSpeed(army) : stackBaseSpeed(army)) * supplyEffectiveness(army)),
    domain,
    ...(army.air ? { airMode: army.air.mode } : {}),
    antiAirRange: !army.air
      ? Math.max(0, ...army.units.map(group =>
        transportStatsForGroup(army, group.typeId) ? 0 : unitType(group.typeId).airRange ?? 0)) || undefined : undefined,
    airDefensePerPass: domain === 'air' ? undefined : army.units.reduce((total, group) =>
      total + (airReturnFire(army, group).aircraft ?? 0) * group.count, 0),
    combatProfile: manifestProfile,
    transport: transport && stats ? {
      kind: 'transport', level: transport.level, shipCount: transportShipCount(transport),
      hp: transportHp(transport), maxHp: transportMaxHp(transport),
      health: transportHealthFraction(transport),
      cargo: transport.cargo.map((cargo) => ({
        typeId: cargo.cargoTypeId,
        shipCount: cargo.shipHp.length,
        health: cargo.shipHp.reduce((sum, hp) => sum + hp, 0) / (cargo.shipHp.length * stats.maxHp),
      })),
    } : null,
    groups: army.units.map((g) => ({
      typeId: g.typeId,
      count: g.count,
      ...(domain === 'land' && isAircraftTruckGroup(army, g) ? { truck: true as const } : {}),
      health: groupHealthFraction(g.typeId, g.count, g.hp),
    })),
  };
}

/**
 * Project one army for the player, or `null` when the player may not know it
 * exists (hidden foreign army). Callers can share one intelligence scan
 * across all of the projected armies.
 */
export function projectArmyView(
  state: GameState,
  world: WorldData,
  viewerCountryId: number,
  armyId: string,
  intelligence?: ArmyIntelligence,
  gameHoursPerRealSecond = 1 / 3_600,
): PlayerArmyView | null {
  const army = state.armies[armyId];
  if (!army) return null;

  const own = army.ownerCountryId === viewerCountryId;
  const observed = intelligence ?? (own ? undefined : computeArmyIntelligence(state, world, viewerCountryId));
  const visibility = observed?.contacts;
  const level = own ? 'visible' : visibility?.get(armyId) ?? 'hidden';
  if (level === 'hidden') return null;

  const owner = state.countries[army.ownerCountryId];
  const fullyVisible = own || level === 'visible';
  const visibleGroups = observed?.partialGroups.get(armyId);
  const visibleArmy = visibleGroups ? { ...army, units: [...visibleGroups] } : army;
  // Observers can read a battle front when its visible formations expose all
  // of their groups. Participants receive the authoritative battle readout.
  const fronts = fullyVisible ? (army.battleFrontIds ?? []).flatMap((frontId) => {
    const front = state.battleFronts?.[frontId];
    if (!front) return [];
    if (!armyParticipatesInFront(army.id, front)) return [];
    if (!own && [...front.sideA.armyIds, ...front.sideB.armyIds].some(id => observed?.partialGroups.has(id))) return [];
    const friendly = front.sideA.countryId === army.ownerCountryId ? front.sideA : front.sideB;
    const enemy = friendly === front.sideA ? front.sideB : front.sideA;
    const hp = (ids: readonly string[]): number => ids.reduce(
      (sum, id) => sum + (state.armies[id] ? stackHp(state.armies[id]) : 0), 0,
    );
    const baseline = (values: Record<string, number>): number => Object.values(values)
      .reduce((sum, value) => sum + value, 0);
    const rates = calculateFrontDamageRates({ state, world }, front);
    const friendlyIsA = friendly === front.sideA;
    const outgoingDamagePerGameHour = friendlyIsA
      ? rates.sideAOutgoingPerGameHour : rates.sideBOutgoingPerGameHour;
    const incomingDamagePerGameHour = friendlyIsA
      ? rates.sideBOutgoingPerGameHour : rates.sideAOutgoingPerGameHour;
    const friendlyHp = hp(friendly.armyIds);
    const enemyHp = hp(enemy.armyIds);
    const friendlyBaselineHp = baseline(friendly.entryMaxHpByArmy);
    const enemyBaselineHp = baseline(enemy.entryMaxHpByArmy);
    const estimatedGameHours = Math.min(
      outgoingDamagePerGameHour > 0 ? enemyHp / outgoingDamagePerGameHour : Infinity,
      incomingDamagePerGameHour > 0 ? friendlyHp / incomingDamagePerGameHour : Infinity,
    );
    const duration = Number.isFinite(estimatedGameHours) ? estimatedGameHours : null;
    return [{
      id: front.id,
      directionNodeId: friendly.directionNodeId,
      role: friendly.role,
      friendlyHp,
      friendlyBaselineHp,
      enemyHp,
      enemyBaselineHp,
      reinforcementCount: Math.max(0, friendly.armyIds.length - 1),
      outgoingDamagePerGameHour,
      incomingDamagePerGameHour,
      friendlyCasualties: Math.max(0, friendlyBaselineHp - friendlyHp),
      enemyCasualties: Math.max(0, enemyBaselineHp - enemyHp),
      estimatedGameHours: duration,
      estimatedRealSeconds: duration !== null && gameHoursPerRealSecond > 0
        ? duration / gameHoursPerRealSecond : null,
      friendlyModifiers: friendlyIsA ? rates.sideAModifiers : rates.sideBModifiers,
      enemyModifiers: friendlyIsA ? rates.sideBModifiers : rates.sideAModifiers,
    }];
  }) : undefined;
  const artilleryGroups = fullyVisible
    ? visibleArmy.units.filter(group => !transportStatsForGroup(visibleArmy, group.typeId) && unitType(group.typeId).engagementRange > 0) : [];
  const navalContact = fullyVisible && isNativeNavy(visibleArmy) ? NAVAL_CONTACT_RADIUS : 0;
  const artilleryRange = Math.max(navalContact, ...artilleryGroups.map((group) => unitType(group.typeId).engagementRange));
  const rangedFire = own ? activeLandArtilleryFire(state, army) : undefined;
  const targetContact = rangedFire
    ? (visibility ?? computeArmyVisibility(state, world, viewerCountryId)).get(rangedFire.targetArmyId) : undefined;
  const supplyPlan = own ? armySupplyPlan(army) : null;
  const air = own ? army.air : undefined;
  const flightTarget = air && airMissionDestination({ state, world }, army, visibility);
  const home = air?.homeProvinceId === undefined ? undefined : provinceById(world, air.homeProvinceId);
  // A generated or custom name can identify a concealed group. Use the same
  // label for all scouted forces so it does not signal a concealed group.
  const knowsName = own || !state.fogOfWar || sharesVision(state, viewerCountryId, army.ownerCountryId);
  return {
    id: army.id,
    name: !fullyVisible ? 'Unidentified force' : knowsName ? army.name : 'Observed force',
    ownerCountryId: army.ownerCountryId,
    ownerName: owner?.name ?? `Country ${army.ownerCountryId}`,
    ownerColor: owner?.color ?? '#888888',
    x: army.x,
    z: army.z,
    own,
    contact: level,
    ...(level === 'contact' ? { contactTypeCount: contactTypeCount(visibleArmy) } : {}),
    graphNodeId: own ? army.graphNodeId : undefined,
    status: fullyVisible ? army.status : 'unknown',
    composition: fullyVisible ? composition(visibleArmy) : null,
    moveOrder: flightTarget ?? (own && army.order ? { x: army.order.destX, z: army.order.destZ } : null),
    moveRoute: flightTarget ? [{ x: army.x, z: army.z }, flightTarget] : [],
    moveIntent: flightTarget ? air?.mission?.kind === 'attack' ? 'attack' : 'move' : own && army.order ? army.order.intent : undefined,
    air: air ? {
      homeProvinceId: air.homeProvinceId,
      homeName: home?.name,
      home: home ? { x: home.center[0], z: home.center[1] } : undefined,
      radius: aircraftRadius(army),
      mission: air.mission?.kind,
      pendingMission: own && air.queued ? structuredClone(air.queued) : undefined,
      pendingGroundOrder: own && air.groundOrder ? { x: air.groundOrder.x, z: air.groundOrder.z } : undefined,
      patrolCenter: air.mission?.kind === 'patrol' ? air.mission.center : undefined,
      repeat: air.mission?.kind === 'attack' ? air.mission.repeat : air.queued?.kind === 'attack' ? air.queued.repeat : undefined,
      refuelRemaining: air.refuelRemaining,
      refuelTotal: air.refuelTotal,
      lastError: air.lastError,
    } : undefined,
    suspendedOrder: own && army.suspendedOrder
      ? { x: army.suspendedOrder.destX, z: army.suspendedOrder.destZ, intent: army.suspendedOrder.intent }
      : null,
    supply: supplyPlan ? {
      capacity: supplyPlan.capacity,
      current: Math.max(0, Math.min(supplyPlan.capacity, army.supply ?? supplyPlan.capacity)),
      connected: army.inSupply ?? false,
      refillMultiplier: state.economyEnabled ? supplyRefillMultiplier(owner, army) : 1,
      shortfalls: state.economyEnabled ? supplyShortfalls(owner, army) : [],
      effectiveness: supplyEffectiveness(army),
      depletionPerHour: supplyPlan.upkeepPerHour,
    } : undefined,
    battleFronts: fronts,
    // The server projection, which also owns the movement graph, fills these.
    legalRetreatExits: [],
    artillery: artilleryRange > 0 ? {
      range: artilleryRange,
      targetArmyId: own ? army.navalCombatTargetArmyId ?? army.artillery?.targetArmyId ?? null : null,
      manualTarget: own ? army.artillery?.manualTarget ?? false : false,
      ...(rangedFire && (targetContact === 'contact' || targetContact === 'visible')
        ? { outgoingDamagePerGameHour: rangedFire.outgoingDamagePerGameHour } : {}),
    } : null,
  };
}
