import { combatTimeHours } from '../../session/time';
import type { SimContext } from '../../sim-context';
import { applyCommand } from '../../commands';
import type { ArmyStack } from '../../units/army';
import type { WorldProvince } from '../../world-data';
import { wrappedDistance } from '../../geometry';
import {
  CONTACT_RADIUS, combatStrength, provinceNode, strengthNear, type AiMemory, type Assessment
} from '../assessment';
import { availableStacks, requiredGarrison } from './defense';
import { canAiEnterProvince } from '../invasion-policy';

/** Move orders spent gathering the loose stacks in one pass. */
const STAGING_ORDERS_PER_PASS = 2;

/** Attack only with this much more weight than the local defence. */
const COMMIT_RATIO = 1.5;
/** ~4 infantry at full strength: below this a stack stages, it does not attack. */
const MIN_ASSAULT_STRENGTH = 400;
/** How far the spearhead will reach for an isolated enemy stack. */
const OPPORTUNITY_RADIUS = 900;
/** Objectives to try before giving up for this pass (skips unreachable ground). */
const OBJECTIVE_TRIES = 3;
/**
 * Missile Site reach. Re-declared from `src/game/strike.ts`, where it is
 * deliberately module-private — keep the two in step if that one is retuned.
 */
const MISSILE_RANGE = 3200;
/** Preserve the prototype's ten-day strike pacing on the 1:1 timeline. */
const STRIKE_COOLDOWN_HOURS = 240;

/** Retake national territory before extending the war into a new objective. */
export function recaptureLostTerritory(session: SimContext, situation: Assessment): boolean {
  if (!situation.lostProvinces.length) return false;
  const spearheads = availableStacks(situation).sort((a, b) => combatStrength(b) - combatStrength(a));
  for (const spearhead of spearheads) {
    const strength = combatStrength(spearhead);
    if (strength < MIN_ASSAULT_STRENGTH) continue;
    const objectives = situation.lostProvinces.slice().sort((a, b) => wrappedDistance(
      spearhead.x, spearhead.z, a.center[0], a.center[1], session.world.width,
    ) - wrappedDistance(
      spearhead.x, spearhead.z, b.center[0], b.center[1], session.world.width,
    ));
    for (const province of objectives) {
      if (strength < oppositionTo(situation, spearhead, province, session.world.width) * COMMIT_RATIO) continue;
      if (applyCommand(session, {
        type: 'attackArmy', countryId: situation.countryId, armyId: spearhead.id,
        target: { kind: 'province', provinceId: province.id },
      }).ok) return true;
    }
  }
  return false;
}

/**
 * 6a. Mobilise. A country whose whole army IS its capital garrison can never
 * free a stack the normal way — the stack is worth more than the city can
 * spare. Split the surplus off instead: the covering garrison stays put and the
 * field army marches. Without this a small nation just sat on its capital.
 */
export function mobilise(session: SimContext, memory: AiMemory, situation: Assessment): void {
  const staging = situation.staging;
  if (!staging) return;
  const stagingNode = provinceNode(session, memory, staging);
  for (const city of situation.cities) {
    let held = 0;
    for (const army of city.garrison) held += combatStrength(army);
    const spare = held - requiredGarrison(city);
    if (spare < MIN_ASSAULT_STRENGTH) continue;
    // Only stacks too big to march off on their own need cutting down.
    const parent = city.garrison.find((army) => !army.order && army.status === 'idle'
      && combatStrength(army) > spare);
    if (!parent) continue;
    // A city that IS the staging point cannot march a detachment to itself, so
    // aim that one at the front — but only when the detachment on its own
    // beats everything in the way, which is the same gate `assault` applies.
    const marchOut = city.node === stagingNode;
    const destination = marchOut ? situation.frontTarget : staging;
    if (!destination) continue;
    if (marchOut && spare < oppositionTo(
      situation, parent, destination, session.world.width,
    ) * COMMIT_RATIO) continue;
    const groups = detachment(parent, spare);
    if (groups.length === 0) continue;
    const done = applyCommand(session, {
      type: 'splitArmy', countryId: situation.countryId, armyId: parent.id,
      groups, x: destination.center[0], z: destination.center[1],
    }).ok;
    if (done) return;
  }
}

/** Up to `budget` worth of fighting units. */
function detachment(
  stack: ArmyStack, budget: number,
): { typeId: string; count: number }[] {
  const groups: { typeId: string; count: number }[] = [];
  let remaining = budget;
  for (const group of stack.units) {
    if (group.count <= 0) continue;
    const perUnit = combatStrength({ ...stack, units: [group] }) / group.count;
    if (perUnit <= 0) continue;
    const take = Math.min(group.count, Math.floor(remaining / Math.max(perUnit, 1)));
    if (take <= 0) continue;
    groups.push({ typeId: group.typeId, count: take });
    remaining -= take * perUnit;
  }
  return groups;
}

/**
 * 6b. Gather. Loose stacks march on ONE staging province behind the front, where
 * `stepMovement` folds arrivals into the stack already resting there — so the
 * country builds a fist instead of feeding the enemy one stack at a time. Rear
 * cities rally their production to the same point.
 */
export function concentrate(session: SimContext, memory: AiMemory, situation: Assessment): void {
  const staging = situation.staging;
  if (!staging) return;
  const stagingNode = provinceNode(session, memory, staging);
  let issued = 0;
  for (const army of availableStacks(situation)) {
    if (army.graphNodeId === stagingNode) continue;
    const done = applyCommand(session, {
      type: 'moveArmy', countryId: situation.countryId, armyId: army.id,
      x: staging.center[0], z: staging.center[1],
    }).ok;
    if (done && (issued += 1) >= STAGING_ORDERS_PER_PASS) break;
  }
  for (const city of situation.cities) {
    if (city.province.id === staging.id || city.threatStrength > 0) continue;
    const rally = session.state.rallyPoints[city.province.id];
    if (rally && rally.x === staging.center[0] && rally.z === staging.center[1]) continue;
    const done = applyCommand(session, {
      type: 'setRally', countryId: situation.countryId, provinceId: city.province.id,
      target: { x: staging.center[0], z: staging.center[1] },
    }).ok;
    if (done) return;
  }
}

/**
 * 7. Commit the massed stack — an isolated enemy first, then enemy ground.
 *
 * The candidate pool used to be every available stack anywhere, so a single
 * freshly-idle detachment on the frontier could get thrown in solo the moment
 * it crossed MIN_ASSAULT_STRENGTH, before `concentrate` had a chance to gather
 * it with the rest of the army — reading as small, repeated attacks ("spam")
 * instead of one committed force. Once a staging point exists, only stacks
 * that have actually arrived there are eligible, so this only ever fires the
 * fist `concentrate` built.
 */
export function assault(session: SimContext, memory: AiMemory, situation: Assessment): void {
  const staging = situation.staging;
  const stagingNode = staging ? provinceNode(session, memory, staging) : null;
  const spearhead = availableStacks(situation)
    .filter((army) => stagingNode === null || army.graphNodeId === stagingNode)
    .sort((a, b) => combatStrength(b) - combatStrength(a))[0];
  if (!spearhead) return;
  const strength = combatStrength(spearhead);
  if (strength < MIN_ASSAULT_STRENGTH) return;
  const width = session.world.width;

  const prey = situation.enemyArmies
    .filter((enemy) => combatStrength(enemy, spearhead) * COMMIT_RATIO < combatStrength(spearhead, enemy))
    .filter((enemy) => canAiEnterProvince(session, situation.countryId, session.world.provinceAt(enemy.x, enemy.z)))
    .map((enemy) => ({
      enemy, distance: wrappedDistance(spearhead.x, spearhead.z, enemy.x, enemy.z, width),
    }))
    .filter((candidate) => candidate.distance < OPPORTUNITY_RADIUS)
    .sort((a, b) => a.distance - b.distance)[0];
  if (prey) {
    const done = applyCommand(session, {
      type: 'attackArmy', countryId: situation.countryId, armyId: spearhead.id,
      target: { kind: 'army', armyId: prey.enemy.id },
    }).ok;
    if (done) return;
  }

  const objectives = situation.invasionObjectives
    .map((province) => ({
      province,
      score: wrappedDistance(
        spearhead.x, spearhead.z, province.center[0], province.center[1], width,
      ) * (situation.enemyCapitals.has(province.id) ? 0.6 : 1),
    }))
    .sort((a, b) => a.score - b.score);
  let tried = 0;
  for (const { province } of objectives) {
    if (strength < oppositionTo(situation, spearhead, province, width) * COMMIT_RATIO) continue;
    // No aim point: `issueAttack` then marches on the province centre without a
    // point-in-province check, and reports failure for ground we cannot reach.
    const done = applyCommand(session, {
      type: 'attackArmy', countryId: situation.countryId, armyId: spearhead.id,
      target: { kind: 'province', provinceId: province.id },
    }).ok;
    if (done || (tried += 1) >= OBJECTIVE_TRIES) return;
  }
}

/**
 * Enemy weight standing in the way of an assault: whatever holds the objective,
 * plus every stack between us and it. A province that looks undefended because
 * it sits behind an intact enemy field army is not undefended, and marching a
 * column past that army to reach it is how the old AI lost its stacks.
 */
function oppositionTo(
  situation: Assessment, from: ArmyStack, target: WorldProvince, width: number,
): number {
  const reach = wrappedDistance(from.x, from.z, target.center[0], target.center[1], width);
  let total = 0;
  for (const enemy of situation.enemyArmies) {
    const toObjective = wrappedDistance(
      enemy.x, enemy.z, target.center[0], target.center[1], width,
    );
    const toUs = wrappedDistance(from.x, from.z, enemy.x, enemy.z, width);
    if (toObjective > CONTACT_RADIUS && (toUs > reach || toObjective > reach)) continue;
    total += combatStrength(enemy, from);
  }
  return total;
}

/** 8. One warhead at the most valuable reachable enemy province, rarely. */
export function strategicStrike(
  session: SimContext, memory: AiMemory, situation: Assessment,
): void {
  const country = session.state.countries[situation.countryId];
  if (!country || (country.warheads ?? 0) < 1) return;
  const now = combatTimeHours(session.state.clock);
  const last = memory.lastStrikeHours.get(situation.countryId);
  if (last !== undefined && now - last < STRIKE_COOLDOWN_HOURS) return;
  const sites = situation.provinces.filter(
    (province) => (session.state.provinceBuildings[province.id]?.missileSite ?? 0) > 0,
  );
  if (sites.length === 0) return;

  const width = session.world.width;
  let best = situation.enemyProvinces[0] ?? null;
  let bestValue = 0;
  for (const province of situation.enemyProvinces) {
    const inRange = sites.some((site) => wrappedDistance(
      site.center[0], site.center[1], province.center[0], province.center[1], width,
    ) <= MISSILE_RANGE);
    if (!inRange) continue;
    const value = strengthNear(
      situation.enemyArmies, province.center[0], province.center[1], CONTACT_RADIUS, width,
    ) + (situation.enemyCapitals.has(province.id) ? 1500 : 0);
    if (value > bestValue) {
      bestValue = value;
      best = province;
    }
  }
  if (!best || bestValue <= 0) return;
  const done = applyCommand(session, {
    type: 'strike', countryId: situation.countryId, provinceId: best.id,
    x: best.center[0], z: best.center[1],
  }).ok;
  if (done) memory.lastStrikeHours.set(situation.countryId, now);
}
