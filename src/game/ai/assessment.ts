/**
 * Read-only situation assessment for the AI.
 *
 * `stepAi` builds these indices ONCE per pass and every AI country plans
 * against them, so the whole AI stays O(provinces + armies) plus per-country
 * work. Nothing in this module mutates `GameState` — all AI mutations go
 * through `applyCommand`.
 */

import type { SimContext } from '../sim-context';
import type { GameState } from '../game-state';
import { areHostile } from '../diplomacy/treaty-effects';
import type { ArmyStack } from '../units/army';
import type { WorldProvince } from '../world-data';
import { wrappedDistance } from '../geometry';
import { nearestNode } from '../movement/graph';
import { canAiEnterProvince, canAiUseSeaAgainst } from './invasion-policy';
import { combatDomain } from '../naval/transport';
import { supplyEffectiveness } from '../combat/supply';
import { unitType } from '../units/unit-catalog';
import { observeArmies, type ObservedArmy } from './observations';

/** An enemy stack this close to a city is a live threat to it (~2 moves). */
export const THREAT_RADIUS = 900;
/** Defenders counted around an objective when testing local superiority. */
export const CONTACT_RADIUS = 500;

/**
 * Cross-pass AI bookkeeping. Deliberately NOT part of `GameState`: it is a
 * planning cache, not simulation truth, and must never enter a save. Keyed by
 * the state object, the same pattern `units/movement.ts` uses for its edge
 * cache. A reload simply re-baselines, which is harmless.
 */
export interface AiMemory {
  /** country id -> province count the first time we saw it (losing-ground test). */
  readonly baselineProvinces: Map<number, number>;
  /** country id -> game-hour of its last strategic strike. */
  readonly lastStrikeHours: Map<number, number>;
  /** country id -> game-hour of its last peace proposal. */
  /** province id -> its road-graph node (resolved once, then reused). */
  readonly provinceNodes: Map<number, number>;
}

const MEMORY = new WeakMap<GameState, AiMemory>();

export function aiMemory(state: GameState): AiMemory {
  let memory = MEMORY.get(state);
  if (!memory) {
    memory = {
      baselineProvinces: new Map(),
      lastStrikeHours: new Map(),
      provinceNodes: new Map(),
    };
    MEMORY.set(state, memory);
  }
  return memory;
}

/**
 * A province's garrison node: the road node fresh units spawn on. Uses the
 * same uncapped `nearestNode` lookup as `production.spawnUnit`, so "standing on
 * the city" means exactly what production means by it. Cached — the scan is
 * linear in `nodeCount` and must not run per tick.
 */
export function provinceNode(
  session: SimContext, memory: AiMemory, province: WorldProvince,
): number {
  let node = memory.provinceNodes.get(province.id);
  if (node === undefined) {
    node = nearestNode(session.graph, province.center[0], province.center[1]);
    memory.provinceNodes.set(province.id, node);
  }
  return node;
}

/**
 * Coarse land fighting weight, preserving an infantry baseline of 100.
 * Known armor matchups and readiness make small bounded adjustments to HP.
 * An unidentified contact has a fixed uncertain weight, never secret HP.
 */
export function combatStrength(stack: ArmyStack | ObservedArmy, against?: ArmyStack | ObservedArmy): number {
  if ('contact' in stack && stack.contact === 'contact') return 300;
  const domain = 'contact' in stack ? stack.domain : combatDomain(stack);
  if (domain !== 'land') return 0;
  const armor = { soft: .5, light: .3, heavy: .2 };
  const targets = against?.units?.filter(group => ['soft', 'light', 'heavy'].includes(unitType(group.typeId).armorClass));
  const targetHp = targets?.reduce((sum, group) => sum + group.hp, 0) ?? 0;
  if (targets?.length && targetHp > 0) {
    for (const key of ['soft', 'light', 'heavy'] as const) armor[key] = targets.reduce((sum, group) => sum
      + (unitType(group.typeId).armorClass === key ? group.hp : 0), 0) / targetHp;
  }
  const infantry = unitType('infantry');
  const baseline = (infantry.attack.soft + infantry.defense.soft) * .5 * .5
    + (infantry.attack.light + infantry.defense.light) * .5 * .3
    + (infantry.attack.heavy + infantry.defense.heavy) * .5 * .2;
  const readiness = 'contact' in stack ? stack.inSupply === false ? .85 : 1 : supplyEffectiveness(stack);
  return (stack.units ?? []).reduce((total, group) => {
    const unit = unitType(group.typeId);
    if (unit.domain === 'air' || unit.domain === 'naval') return total;
    const firepower = (unit.attack.soft + unit.defense.soft) * .5 * armor.soft
      + (unit.attack.light + unit.defense.light) * .5 * armor.light
      + (unit.attack.heavy + unit.defense.heavy) * .5 * armor.heavy;
    return total + Math.max(0, group.hp) * Math.max(.65, Math.min(1.35, Math.sqrt(firepower / Math.max(1, baseline)))) * readiness;
  }, 0);
}

/** Combined combat weight of `armies` within `radius` of a world point. */
export function strengthNear(
  armies: readonly (ArmyStack | ObservedArmy)[], x: number, z: number, radius: number, worldWidth: number,
): number {
  let total = 0;
  for (const army of armies) {
    if (wrappedDistance(army.x, army.z, x, z, worldWidth) <= radius) total += combatStrength(army);
  }
  return total;
}

/** One of our cities and how well it is currently held. */
export interface CityStatus {
  readonly province: WorldProvince;
  readonly node: number;
  readonly isCapital: boolean;
  readonly garrison: ArmyStack[];
  readonly garrisonStrength: number;
  readonly threatStrength: number;
}

export interface ThreatenedFront {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly friendlyStrength: number;
  readonly enemyStrength: number;
}

export interface Assessment {
  readonly countryId: number;
  readonly armies: readonly ArmyStack[];
  readonly provinces: readonly WorldProvince[];
  /** Urban provinces plus the capital — the places worth garrisoning. */
  readonly cities: readonly CityStatus[];
  readonly capital: CityStatus | null;
  readonly enemyIds: ReadonlySet<number>;
  readonly enemyArmies: readonly ObservedArmy[];
  readonly observedEnemies?: readonly ObservedArmy[];
  readonly enemyProvinces: readonly WorldProvince[];
  readonly invasionObjectives: readonly WorldProvince[];
  /** Originally ours, currently held by a belligerent. */
  readonly lostProvinces: readonly WorldProvince[];
  /** Active combat fronts where enemy fighting weight exceeds ours. */
  readonly threatenedFronts: readonly ThreatenedFront[];
  /** enemy country id -> provinces it holds, for "who is the strongest enemy". */
  readonly enemySizes: ReadonlyMap<number, number>;
  /** Enemy capital province ids — the objectives worth weighting. */
  readonly enemyCapitals: ReadonlySet<number>;
  /** Enemy province nearest our capital — the axis the front forms along. */
  readonly frontTarget: WorldProvince | null;
  /** Our own province nearest `frontTarget`; where loose stacks gather. */
  readonly staging: WorldProvince | null;
  readonly atWar: boolean;
  /** Fewer provinces than we started with, or the capital is threatened. */
  readonly losing: boolean;
}

export function indexArmies(state: GameState): Map<number, ArmyStack[]> {
  const byOwner = new Map<number, ArmyStack[]>();
  for (const army of Object.values(state.armies)) {
    const list = byOwner.get(army.ownerCountryId);
    if (list) list.push(army);
    else byOwner.set(army.ownerCountryId, [army]);
  }
  return byOwner;
}

export function indexProvinces(session: SimContext): Map<number, WorldProvince[]> {
  const byOwner = new Map<number, WorldProvince[]>();
  for (const province of session.world.provinces) {
    const owner = session.state.provinceOwners[province.id] ?? 0;
    if (!owner) continue;
    const list = byOwner.get(owner);
    if (list) list.push(province);
    else byOwner.set(owner, [province]);
  }
  return byOwner;
}

export function assess(
  session: SimContext,
  memory: AiMemory,
  countryId: number,
  armiesByOwner: ReadonlyMap<number, ArmyStack[]>,
  provincesByOwner: ReadonlyMap<number, WorldProvince[]>,
): Assessment {
  const { state, world } = session;
  const armies = (armiesByOwner.get(countryId) ?? []).filter(army => !army.air && combatDomain(army) === 'land');
  const provinces = provincesByOwner.get(countryId) ?? [];

  const enemyIds = new Set<number>();
  for (const other of Object.values(state.countries)) {
    if (other.id !== countryId && areHostile(state, countryId, other.id)) {
      enemyIds.add(other.id);
    }
  }
  const observedEnemies = observeArmies(state, world, countryId).filter(army => enemyIds.has(army.ownerCountryId));
  const enemyArmies = observedEnemies.filter(army => !army.domain || army.domain === 'land');
  const enemyProvinces: WorldProvince[] = [];
  const enemySizes = new Map<number, number>();
  const enemyCapitals = new Set<number>();
  for (const enemyId of enemyIds) {
    const held = provincesByOwner.get(enemyId) ?? [];
    for (const province of held) enemyProvinces.push(province);
    enemySizes.set(enemyId, held.length);
    const seat = world.countries.find((c) => c.id === enemyId)?.capitalProvinceId;
    if (seat !== undefined) enemyCapitals.add(seat);
  }

  const capitalId = world.countries.find((c) => c.id === countryId)?.capitalProvinceId ?? -1;
  const cities: CityStatus[] = [];
  let capital: CityStatus | null = null;
  for (const province of provinces) {
    if (!province.urban && province.id !== capitalId) continue;
    const node = provinceNode(session, memory, province);
    const garrison = armies.filter(a => a.graphNodeId === node && ['idle', 'engaged'].includes(a.status)
      && !a.order && wrappedDistance(a.x, a.z, session.graph.nodeX[node], session.graph.nodeZ[node], world.width) <= 1);
    let garrisonStrength = 0;
    for (const army of garrison) garrisonStrength += combatStrength(army);
    const status: CityStatus = {
      province,
      node,
      isCapital: province.id === capitalId,
      garrison,
      garrisonStrength,
      threatStrength: strengthNear(
        enemyArmies, province.center[0], province.center[1], THREAT_RADIUS, world.width,
      ),
    };
    cities.push(status);
    if (province.id === capitalId) capital = status;
  }
  // Capital first, then the most badly outmatched city.
  cities.sort((a, b) => Number(b.province.id === capitalId) - Number(a.province.id === capitalId)
    || (b.threatStrength - b.garrisonStrength) - (a.threatStrength - a.garrisonStrength));

  const anchor = capital?.province ?? provinces[0] ?? null;
  let landComponents: Set<number> | undefined;
  const invasionObjectives = enemyProvinces.filter((province) => {
    if (!canAiEnterProvince(session, countryId, province.id)) return false;
    if (canAiUseSeaAgainst(session, countryId, state.provinceOwners[province.id] ?? 0)) return true;
    const component = session.graph.component;
    landComponents ??= new Set([
      ...provinces.map((held) => component[provinceNode(session, memory, held)]),
      ...armies.map((army) => component[army.graphNodeId]),
    ]);
    const objectiveComponent = component[provinceNode(session, memory, province)];
    return objectiveComponent >= 0 && landComponents.has(objectiveComponent);
  });
  const frontTarget = anchor ? nearestProvince(invasionObjectives, anchor, world.width) : null;
  const staging = frontTarget ? nearestProvince(provinces, frontTarget, world.width) : null;
  const lostProvinces = world.provinces.filter((province) => world.provinceOwner(province.id) === countryId
    && enemyIds.has(state.provinceOwners[province.id] ?? 0));
  const threatenedFronts: ThreatenedFront[] = [];
  const knownById = new Map(observedEnemies.map(army => [army.id, army]));
  for (const front of Object.values(state.battleFronts)) {
    const friendly = front.sideA.countryId === countryId ? front.sideA
      : front.sideB.countryId === countryId ? front.sideB : null;
    if (!friendly) continue;
    const enemy = friendly === front.sideA ? front.sideB : front.sideA;
    if (!enemyIds.has(enemy.countryId)) continue;
    const friendlyStrength = friendly.armyIds.reduce((sum, id) => sum
      + (state.armies[id]?.ownerCountryId === countryId ? combatStrength(state.armies[id]) : 0), 0);
    const enemyStrength = enemy.armyIds.reduce((sum, id) => sum
      + (knownById.has(id) ? combatStrength(knownById.get(id)!) : 0), 0);
    if (enemyStrength <= friendlyStrength) continue;
    threatenedFronts.push({ id: front.id, x: front.x, z: front.z, friendlyStrength, enemyStrength });
  }
  threatenedFronts.sort((a, b) => (b.enemyStrength - b.friendlyStrength)
    - (a.enemyStrength - a.friendlyStrength) || a.id.localeCompare(b.id));

  const baseline = memory.baselineProvinces.get(countryId);
  if (baseline === undefined) memory.baselineProvinces.set(countryId, provinces.length);

  return {
    countryId,
    armies,
    provinces,
    cities,
    capital,
    enemyIds,
    enemyArmies,
    observedEnemies,
    enemyProvinces,
    invasionObjectives,
    lostProvinces,
    threatenedFronts,
    enemySizes,
    enemyCapitals,
    frontTarget,
    staging,
    atWar: enemyIds.size > 0,
    losing: provinces.length < (baseline ?? provinces.length)
      || (capital !== null && capital.threatStrength > capital.garrisonStrength),
  };
}

function nearestProvince(
  candidates: readonly WorldProvince[], to: WorldProvince, worldWidth: number,
): WorldProvince | null {
  let best: WorldProvince | null = null;
  let bestDistance = Infinity;
  for (const candidate of candidates) {
    const distance = wrappedDistance(
      candidate.center[0], candidate.center[1], to.center[0], to.center[1], worldWidth,
    );
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}
