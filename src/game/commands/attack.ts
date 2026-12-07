import { isNativeNavy } from '../units/army';
import { fleetAttackRange, isWater, issueFleetMove } from '../naval/navigation';
import { wrapX } from '../geometry';
/** Typed province/army attack handling, including artillery-only targeting. */

import type { SimContext } from '../sim-context';
import { ensureArmyRuntimeState } from '../units/army';
import { unitType } from '../units/unit-catalog';
import { issueMoveOrder } from '../units/movement';
import type { ExactMoveGoal } from '../movement/orders';
import type { ArmyStack } from '../units/army';
import { nearestRoadPosition, type LandGraph } from '../movement/graph';
import { routeFromArmy } from '../movement/position';
import { combinedGraph } from '../movement/naval';
import { computeArmyVisibility } from '../visibility';
import { relationOf } from '../game-state';
import { activeTreaty } from '../diplomacy/treaty-effects';
import { declareTreatyWar, warDeclarationBlock } from '../diplomacy/war';
import { wrappedDistance } from '../geometry';
import type { AttackCommand, CommandResult } from './types';
import { invasionEdgeAllowed, movementEdgeAllowed } from '../movement/policy';
import { canAiEnterProvince, canAiTakeSeaRoute } from '../ai/invasion-policy';
import { movementEdgeTravelCost } from '../movement/speed';
import { combatDomain, transportStatsForGroup } from '../naval/transport';
import { NAVAL_CONTACT_RADIUS, PROVINCE_CAPTURE_RADIUS } from '../combat/constants';
import { isAirborne } from '../air/state';
import { issueAerialAttack } from '../air/operations';

function reachableProvinceNode(
  ctx: SimContext, army: ArmyStack, provinceId: number, targetX: number, targetZ: number, maxDistance = Infinity,
): ({ x: number; z: number } & ExactMoveGoal) | CommandResult {
  const nodes: number[] = [];
  for (let node = 0; node < ctx.graph.nodeCount; node += 1) {
    const x = ctx.graph.nodeX[node], z = ctx.graph.nodeZ[node];
    if (wrappedDistance(x, z, targetX, targetZ, ctx.world.width) <= maxDistance
      && (Number.isFinite(maxDistance) || ctx.world.provinceAt(x, z) === provinceId)) nodes.push(node);
  }
  if (!nodes.length) return { ok: false, reason: 'Target is not reachable.' };
  nodes.sort((a, b) => wrappedDistance(
    ctx.graph.nodeX[a], ctx.graph.nodeZ[a], targetX, targetZ, ctx.world.width,
  ) - wrappedDistance(
    ctx.graph.nodeX[b], ctx.graph.nodeZ[b], targetX, targetZ, ctx.world.width,
  ) || a - b);
  const provinceOwner = ctx.state.provinceOwners[provinceId] ?? 0;
  const prospectiveWars = new Set(provinceOwner > 0 ? [provinceOwner] : []);
  const allowSea = canAiTakeSeaRoute(ctx, army.ownerCountryId, provinceId);
  const reachableIn = (
    graph: LandGraph, allowNeutral: boolean,
  ): ExactMoveGoal | null => {
    const allowed = allowNeutral ? invasionEdgeAllowed(ctx, army.ownerCountryId, allowSea)
      : movementEdgeAllowed(ctx, army.ownerCountryId, false, prospectiveWars, allowSea);
    const cost = movementEdgeTravelCost(
      ctx, army, graph, allowNeutral
        ? new Set(Object.keys(ctx.state.countries).map(Number)) : prospectiveWars,
    );
    for (const node of nodes) {
      if (routeFromArmy(ctx, army, node, allowed, graph, cost)) return { graph, nodeId: node };
    }
    return null;
  };
  const merged = combinedGraph(ctx.graph);
  const goal = reachableIn(ctx.graph, false) ?? reachableIn(merged, false)
    ?? reachableIn(ctx.graph, true) ?? reachableIn(merged, true);
  return goal === null
    ? { ok: false, reason: 'Attack route unavailable.' }
    : { ...goal, x: ctx.graph.nodeX[goal.nodeId!], z: ctx.graph.nodeZ[goal.nodeId!] };
}

export function issueAttack(ctx: SimContext, command: AttackCommand): CommandResult {
  const army = ctx.state.armies[command.armyId];
  if (army.air) return issueAerialAttack(ctx, army, command);
  ensureArmyRuntimeState(army);
  const artilleryOnly = army.units.length > 0
    && army.units.every((group) => unitType(group.typeId).baseId === 'artillery');
  if (army.upgrade) return {ok:false,reason:'Army is upgrading.'};
  if (command.target.kind === 'province') {
    if (isNativeNavy(army)) return {ok:false,reason:'Fleets cannot capture land. Select an enemy force to bombard.'};
    if (artilleryOnly) {
      return { ok: false, reason: 'Artillery-only armies must select an enemy currently in range.' };
    }
    const provinceId = command.target.provinceId;
    const province = ctx.world.provinces.find((item) => item.id === provinceId);
    if (!province) return { ok: false, reason: 'No such province.' };
    const hasClickPoint = command.target.x !== undefined && command.target.z !== undefined;
    if ((command.target.x === undefined) !== (command.target.z === undefined)) {
      return { ok: false, reason: 'Attack point is incomplete.' };
    }
    const destinationX = hasClickPoint ? command.target.x! : province.center[0];
    const destinationZ = hasClickPoint ? command.target.z! : province.center[1];
    if (hasClickPoint && ctx.world.provinceAt(destinationX, destinationZ) !== provinceId) {
      return { ok: false, reason: 'Attack point does not belong to that province.' };
    }
    if ((ctx.state.provinceOwners[province.id] ?? 0) === army.ownerCountryId) {
      return { ok: false, reason: 'You already hold that province — move there instead.' };
    }
    const provinceOwner = ctx.state.provinceOwners[province.id] ?? 0;
    if (provinceOwner > 0 && relationOf(ctx.state, army.ownerCountryId, provinceOwner) === 'allied') {
      return { ok: false, reason: 'That province belongs to an ally — move there instead.' };
    }
    const protectedByTreaty = provinceOwner > 0 ? warDeclarationBlock(ctx.state, army.ownerCountryId, provinceOwner) : undefined;
    if (protectedByTreaty) return { ok: false, reason: protectedByTreaty };
    if (!canAiEnterProvince(ctx, army.ownerCountryId, provinceId)) {
      return { ok: false, reason: 'Invasion beyond the core border is restricted.' };
    }
    const centerClick = !hasClickPoint || wrappedDistance(
      destinationX, destinationZ, province.center[0], province.center[1], ctx.world.width,
    ) <= 0.01;
    const merged = combinedGraph(ctx.graph);
    const centerNode = centerClick ? reachableProvinceNode(ctx, army, province.id, destinationX, destinationZ, PROVINCE_CAPTURE_RADIUS) : null;
    const exactRoad = !centerNode || 'ok' in centerNode
      ? nearestRoadPosition(
        ctx.graph, destinationX, destinationZ, centerClick ? PROVINCE_CAPTURE_RADIUS : 600, -1,
        (x, z) => ctx.world.provinceAt(x, z) === province.id,
      ) ?? nearestRoadPosition(
        merged, destinationX, destinationZ, centerClick ? PROVINCE_CAPTURE_RADIUS : 600, -1,
        (x, z) => ctx.world.provinceAt(x, z) === province.id,
      ) : null;
    const destination = centerNode && !('ok' in centerNode) ? centerNode : exactRoad
      ? { graph: ctx.graph.component[army.graphNodeId] === ctx.graph.component[exactRoad.from]
          ? ctx.graph : merged,
        roadPosition: exactRoad, x: exactRoad.x, z: exactRoad.z }
      : centerNode ?? reachableProvinceNode(ctx, army, province.id, destinationX, destinationZ);
    if ('ok' in destination) return destination;
    return issueMoveOrder(
      ctx, army.id, destination.x, destination.z, 'attack',
      { kind: 'province', provinceId: province.id, x: destination.x, z: destination.z },
      command.confirmedWarCountryIds,
      [ctx.state.provinceOwners[province.id] ?? 0],
      destination,
    );
  }

  const target = ctx.state.armies[command.target.armyId];
  if (!target) return { ok: false, reason: 'No valid hostile force.' };
  if (target.ownerCountryId === army.ownerCountryId) return { ok: false, reason: 'That is one of your own forces.' };
  const contact = computeArmyVisibility(ctx.state, ctx.world, army.ownerCountryId).get(target.id);
  // A contact can be targeted without revealing its detailed composition.
  if (!contact || contact === 'hidden') return { ok: false, reason: 'No valid hostile force.' };
  const airborne = isAirborne(target);
  const airRange = airborne ? Math.max(0, ...army.units.map(group => transportStatsForGroup(army, group.typeId) ? 0 : unitType(group.typeId).airRange ?? 0)) : 0;
  if (airborne && !airRange) return { ok: false, reason: 'This formation cannot attack airborne targets.' };
  if (relationOf(ctx.state, army.ownerCountryId, target.ownerCountryId) === 'allied') {
    return { ok: false, reason: 'That is an allied force.' };
  }
  if (activeTreaty(ctx.state, army.ownerCountryId, target.ownerCountryId, 'ceasefire')) {
    return { ok: false, reason: 'This force is protected by a ceasefire.' };
  }
  const reason = warDeclarationBlock(ctx.state, army.ownerCountryId, target.ownerCountryId);
  if (reason) return { ok: false, reason };
  const required = relationOf(ctx.state, army.ownerCountryId, target.ownerCountryId) === 'war'
    ? [] : [target.ownerCountryId];
  const distance = wrappedDistance(army.x, army.z, target.x, target.z, ctx.world.width);
  if (airborne) {
    if (army.order || army.battleFrontIds?.length || army.status !== 'idle' && army.status !== 'atSea') {
      return { ok: false, reason: 'Stop before targeting aircraft.' };
    }
    if (distance > airRange) return { ok: false, reason: 'Target is outside Anti-Air range.' };
    if (required.some(id => !command.confirmedWarCountryIds?.includes(id))) {
      return { ok: false, reason: 'War declaration required.', requiredWarCountryIds: required };
    }
    for (const id of required) declareTreatyWar(ctx.state, army.ownerCountryId, id, ctx.wallTimeMs);
    army.airDefenseTargetArmyId = target.id;
    army.navalTargetArmyId = null;
    if (army.artillery) army.artillery = { targetArmyId: null, manualTarget: false };
    return { ok: true };
  }
  if (isNativeNavy(army)) {
    if (required.some((id) => !command.confirmedWarCountryIds?.includes(id))) return {ok:false,reason:'War declaration required.',requiredWarCountryIds:required};
    const range = fleetAttackRange(army, target);
    let result: CommandResult;
    if (distance <= range) {
      army.navalTargetArmyId = target.id; army.order = null; army.navalRoute = [];
      army.artillery = { targetArmyId: target.id, manualTarget: true };
      result = {ok:true};
    } else {
      let goal = isWater(ctx.world, target) ? {x:target.x,z:target.z} : null;
      if (!goal) {
        const candidates: Array<{x:number;z:number}> = [];
        for (let radius = 8; radius < range; radius += 8) for (let i = 0; i < 32; i++) {
          const point = {x:wrapX(target.x + Math.cos(i*Math.PI/16)*radius,ctx.world.width),z:target.z+Math.sin(i*Math.PI/16)*radius};
          if (isWater(ctx.world, point)) candidates.push(point);
        }
        candidates.sort((a,b)=>wrappedDistance(army.x,army.z,a.x,a.z,ctx.world.width)-wrappedDistance(army.x,army.z,b.x,b.z,ctx.world.width));
        goal = candidates[0] ?? null;
      }
      if (!goal) return {ok:false,reason:'The target is too far inland for this fleet.'};
      result = issueFleetMove(ctx,army,goal.x,goal.z,'attack',{kind:'army',armyId:target.id,lastKnownX:target.x,lastKnownZ:target.z});
    }
    if (result.ok) for (const id of required) declareTreatyWar(ctx.state, army.ownerCountryId, id, ctx.wallTimeMs);
    return result;
  }
  if (combatDomain(target) === 'naval') {
    const inTransport = army.status === 'atSea' && Boolean(army.transport);
    const range = inTransport ? NAVAL_CONTACT_RADIUS
      : Math.max(NAVAL_CONTACT_RADIUS, ...army.units.map(group => unitType(group.typeId).engagementRange));
    if (distance > range) return {ok:false,reason:inTransport
      ? 'Naval target is beyond transport combat range.' : 'Naval target is beyond coastal combat/artillery range.'};
    if (required.some((id) => !command.confirmedWarCountryIds?.includes(id))) return {ok:false,reason:'War declaration required.',requiredWarCountryIds:required};
    if (army.order || (army.status !== 'idle' && !inTransport)) return {ok:false,reason:'Stop before firing at a naval target.'};
    for (const id of required) declareTreatyWar(ctx.state, army.ownerCountryId, id, ctx.wallTimeMs);
    army.navalTargetArmyId = target.id;
    if (!inTransport && army.units.some(group=>unitType(group.typeId).engagementRange > 0)) army.artillery = {targetArmyId:target.id,manualTarget:true};
    return {ok:true};
  }
  if (artilleryOnly) {
    if (army.status !== 'idle' || army.order) {
      return { ok: false, reason: 'Artillery must be stationary.' };
    }
    const range = Math.max(...army.units.map((group) => unitType(group.typeId).engagementRange));
    if (distance > range) {
      return { ok: false, reason: 'Target is outside artillery range.' };
    }
    if (target.retreat?.protected) return { ok: false, reason: 'That army is in protected retreat.' };
    if (required.some((id) => !command.confirmedWarCountryIds?.includes(id))) {
      return { ok: false, reason: 'War declaration required.', requiredWarCountryIds: required };
    }
    for (const id of required) declareTreatyWar(ctx.state, army.ownerCountryId, id, ctx.wallTimeMs);
    army.artillery!.targetArmyId = target.id;
    army.artillery!.manualTarget = true;
    return { ok: true };
  }
  return issueMoveOrder(
    ctx, army.id, target.x, target.z, 'attack',
    { kind: 'army', armyId: target.id, lastKnownX: target.x, lastKnownZ: target.z },
    command.confirmedWarCountryIds, [target.ownerCountryId],
  );
}
