import { isNativeNavy } from '../units/army';
import { issueFleetMove } from '../naval/navigation';
import type { SimContext } from '../sim-context';
import type { ArmyStack, MoveOrder } from '../units/army';
import { ensureArmyRuntimeState } from '../units/army';
import { occupiedEdge, routeFromArmy } from './position';
import { nearestNode, nearestRoadPosition, type LandGraph, type RoadPosition } from './graph';
import { relationOf } from '../game-state';
import { declareTreatyWar, warDeclarationBlock } from '../diplomacy/war';
import { movementEdgeAllowed, warsRequiredForPath } from './policy';
import { canAiEnterProvince, canAiTakeSeaRoute } from '../ai/invasion-policy';
import { combinedGraph, isNavalStatus } from './naval';
import { armyParticipatesInFront } from '../combat/membership';
import { movementEdgeTravelCost } from './speed';
import { wrappedDistance, wrapX } from '../geometry';
import { routeToRoadPosition } from './road-route';
import { issueAircraftMove, stopAirOperations } from '../air/operations';
import { truckDestinationBase } from '../air/trucks';

/** A final open-water leg must stay in water; the sea graph supplies its approach. */
function clearSeaLeg(session: SimContext, from: number, x: number, z: number): boolean {
  let dx = x - session.graph.nodeX[from];
  const width = session.world.width;
  if (dx > width / 2) dx -= width;
  else if (dx < -width / 2) dx += width;
  const dz = z - session.graph.nodeZ[from];
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 12));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    // Port nodes can sit a few units inland on the coast.
    if (t * Math.hypot(dx, dz) < 18) continue;
    if (session.world.provinceAt(wrapX(session.graph.nodeX[from] + dx * t, width),
      session.graph.nodeZ[from] + dz * t) >= 0) return false;
  }
  return true;
}

export interface MoveOrderResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly nodes?: number;
  readonly requiredWarCountryIds?: readonly number[];
}

export interface ExactMoveGoal {
  readonly graph: LandGraph;
  readonly nodeId?: number;
  readonly roadPosition?: RoadPosition;
}

export function installOrder(
  army: ArmyStack, path: readonly number[], destX: number, destZ: number,
  intent: 'move' | 'attack', target?: MoveOrder['target'],
  roadDestination?: MoveOrder['roadDestination'],
  seaDestination?: MoveOrder['seaDestination'],
  serial?: number,
): void {
  army.order = { serial, path: path.slice(1), destX, destZ, intent, target, roadDestination, seaDestination, edgeProgress: 0 };
  army.suspendedOrder = null;
  if (army.status !== 'atSea') army.status = 'moving';


}

/** Create a route and atomically declare every confirmed transit war. */
export function issueMoveOrder(
  session: SimContext, armyId: string, destX: number, destZ: number,
  intent: 'move' | 'attack' = 'move', target?: MoveOrder['target'],
  confirmedWarCountryIds: readonly number[] = [],
  forcedWarCountryIds: readonly number[] = [],
  exactGoal?: ExactMoveGoal,
): MoveOrderResult {
  const army = session.state.armies[armyId];
  if (!army) return { ok: false, reason: 'No such army.' };
  if (army.air?.stranded) return { ok: false, reason: 'These aircraft trucks have no nearby road access.' };
  if (army.air && army.air.mode !== 'truck') {
    if (army.upgrade) return { ok: false, reason: 'Army is upgrading.' };
    return issueAircraftMove(session, army, destX, destZ, confirmedWarCountryIds);
  }
  const truckBase = army.air?.mode === 'truck' ? truckDestinationBase(session, army, destX, destZ) : undefined;
  if (truckBase) {
    [destX, destZ] = truckBase.center;
    target = { kind: 'position', x: destX, z: destZ };
  }
  ensureArmyRuntimeState(army);
  if (army.upgrade) return { ok: false, reason: 'Army is upgrading.' };
  army.battleFrontIds = army.battleFrontIds!.filter((frontId) => {
    const front = session.state.battleFronts[frontId];
    return Boolean(front && armyParticipatesInFront(army.id, front));
  });
  if (army.status === 'engaged' && army.battleFrontIds!.length === 0) army.status = 'idle';
  if (army.status === 'engaged') return { ok: false, reason: 'Army is in close combat.' };
  if (army.status === 'retreating') return { ok: false, reason: 'Army is retreating.' };
  if (isNativeNavy(army)) return issueFleetMove(session, army, destX, destZ, intent, target);
  const crossing = army.status === 'atSea' ? army.navalCrossing : null;
  if (isNavalStatus(army.status) && !crossing) {
    return { ok: false, reason: 'Army is embarking or disembarking.' };
  }

  const provinceId = target?.kind === 'province' ? target.provinceId : session.world.provinceAt(destX, destZ);
  if (!canAiEnterProvince(session, army.ownerCountryId, provinceId)) {
    return { ok: false, reason: 'Invasion beyond the core border is restricted.' };
  }
  const allowSea = canAiTakeSeaRoute(session, army.ownerCountryId, provinceId, target);
  const starts = [{ army, continuesCrossing: false }];
  if (crossing && crossing.fromNodeId !== crossing.toNodeId) {
    const { toNodeId } = crossing;
    const { nodeX, nodeZ } = session.graph;
    const forward = { ...army, graphNodeId: toNodeId, x: nodeX[toNodeId], z: nodeZ[toNodeId] };
    const throughAnchor = (node: number): number =>
      wrappedDistance(army.x, army.z, nodeX[node], nodeZ[node], session.world.width)
      + wrappedDistance(nodeX[node], nodeZ[node], destX, destZ, session.world.width);
    starts.unshift({ army: forward, continuesCrossing: true });
    starts.sort((a, b) => throughAnchor(a.army.graphNodeId) - throughAnchor(b.army.graphNodeId));
  }
  const merged = combinedGraph(session.graph);
  type Candidate = { graph: LandGraph; goal?: number; road?: RoadPosition; sea?: boolean };
  const nodeTarget = target?.kind === 'army';
  const candidates: Candidate[] = exactGoal
    ? [{ graph: exactGoal.graph, goal: exactGoal.nodeId, road: exactGoal.roadPosition }]
    : nodeTarget ? [
      {
        graph: session.graph,
        goal: nearestNode(
          session.graph, destX, destZ, 600,
          session.graph.component[army.graphNodeId] ?? -1,
        ),
      },
      {
        graph: merged,
        goal: nearestNode(
          merged, destX, destZ, 600, merged.component[army.graphNodeId] ?? -1,
        ),
      },
    ] : (() => {
      if (session.world.provinceAt(destX, destZ) < 0) {
        const seaNodes: Array<{ node: number; distance: number }> = [];
        for (let node = 0; node < merged.nodeCount; node += 1) {
          if (!merged.seaAdjacency[node]?.length
            || merged.component[node] !== merged.component[army.graphNodeId]) continue;
          const distance = wrappedDistance(merged.nodeX[node], merged.nodeZ[node], destX, destZ, merged.width);
          seaNodes.push({ node, distance });
        }
        seaNodes.sort((a, b) => a.distance - b.distance);
        const seaCandidates: Candidate[] = [];
        for (const { node } of seaNodes) {
          if (clearSeaLeg(session, node, destX, destZ)) {
            seaCandidates.push({ graph: merged, goal: node, sea: true });
            if (seaCandidates.length === 12) break;
          }
        }
        return seaCandidates;
      }
      const landRoad = nearestRoadPosition(session.graph, destX, destZ, 600) ?? undefined;
      const combinedRoad = nearestRoadPosition(merged, destX, destZ, 600) ?? undefined;
      const roadCandidates: Candidate[] = [
        { graph: session.graph, road: landRoad },
        { graph: merged, road: combinedRoad },
      ];
      // A pure ferry fixture (or a migrated node-only graph) has no land road
      // geometry to snap to. Its coastal endpoint remains a valid exact graph
      // destination; generated worlds continue to require a road position.
      if (!landRoad && !combinedRoad && !(session.graph.edges?.length > 0)) {
        roadCandidates.push({ graph: merged, goal: nearestNode(
          merged, destX, destZ, 600, merged.component[army.graphNodeId] ?? -1,
        ) });
      }
      return roadCandidates;
    })();
  const adjustedGoal = (goal: number): number => {
    if (target?.kind !== 'army' || goal !== army.graphNodeId) return goal;
    const opponent = session.state.armies[target.armyId];
    return opponent ? (opponent.edge?.to ?? opponent.order?.path[0] ?? goal) : goal;
  };
  type Planned = { path: number[]; destX: number; destZ: number; continuesCrossing: boolean;
    roadDestination?: MoveOrder['roadDestination']; seaDestination?: MoveOrder['seaDestination'] };
  const plan = (
    allowed: ReturnType<typeof movementEdgeAllowed> | undefined,
    prospectiveWars: ReadonlySet<number>,
  ): Planned | null => {
    for (const candidate of candidates) {
      if (candidate.sea && !allowSea) continue;
      for (const { army: start, continuesCrossing } of starts) {
        if (continuesCrossing && (!allowSea || (allowed && !allowed(army.graphNodeId, start.graphNodeId)))) continue;
        const prefix = continuesCrossing ? [army.graphNodeId] : [];
        if (candidate.road) {
          const route = routeToRoadPosition(session, start, candidate.graph, candidate.road, allowed, prospectiveWars);
          if (route) return { ...route, path: [...prefix, ...route.path], continuesCrossing,
            destX: candidate.road.x, destZ: candidate.road.z };
          continue;
        }
        const goal = adjustedGoal(candidate.goal ?? -1);
        if (goal < 0) continue;
        const cost = movementEdgeTravelCost(session, start, candidate.graph, prospectiveWars);
        const path = routeFromArmy(session, start, goal, allowed, candidate.graph, cost);
        if (path) return { path: [...prefix, ...path], continuesCrossing,
          destX: candidate.sea ? destX : candidate.graph.nodeX[goal],
          destZ: candidate.sea ? destZ : candidate.graph.nodeZ[goal],
          ...(candidate.sea ? { seaDestination: { x: destX, z: destZ, anchorNodeId: goal } } : {}) };
      }
    }
    return null;
  };

  const forced = new Set(forcedWarCountryIds.filter((countryId) => (
    countryId > 0 && countryId !== army.ownerCountryId
      && relationOf(session.state, army.ownerCountryId, countryId) !== 'war'
      && relationOf(session.state, army.ownerCountryId, countryId) !== 'allied'
  )));
  // Existing wars/allies (plus a mandatory target war) get absolute routing
  // priority. A neutral shortcut is considered only when neither a land route
  // nor a naval route works without opening an additional war.
  const preferred = plan(
    movementEdgeAllowed(session, army.ownerCountryId, false, forced, allowSea), forced,
  );
  const everyPotentialEnemy = new Set(Object.keys(session.state.countries)
    .map(Number).filter((countryId) => countryId !== army.ownerCountryId
      && relationOf(session.state, army.ownerCountryId, countryId) !== 'allied'));
  const fallback = preferred ?? plan(movementEdgeAllowed(session, army.ownerCountryId, false, everyPotentialEnemy, allowSea), everyPotentialEnemy);
  if (!fallback) {
    if (exactGoal) return { ok: false, reason: 'No legal route to that location.' };
    if (session.world.provinceAt(destX, destZ) < 0) return {
      ok: false, reason: 'No usable sea route reaches that water.' };
    const anyGoal = nearestRoadPosition(merged, destX, destZ, 600);
    return !anyGoal
      ? { ok: false, reason: 'That destination is off the road network; pick a spot on land.' }
      : { ok: false, reason: 'That destination is on a separate landmass with no usable naval crossing.' };
  }

  const alreadyThere = fallback.path.length < 2 && !fallback.seaDestination && !crossing;
  if (alreadyThere && intent === 'move') return { ok: false, reason: 'Already there.' };
  const required = new Set(forced);
  if (!preferred) {
    for (const countryId of warsRequiredForPath(
      session, army, fallback.path, fallback.roadDestination,
    )) required.add(countryId);
  }
  const confirmed = new Set(confirmedWarCountryIds);
  for (const countryId of required) {
    const reason = warDeclarationBlock(session.state, army.ownerCountryId, countryId);
    if (reason) return { ok: false, reason };
  }
  const missing = [...required].sort((a, b) => a - b).filter((id) => !confirmed.has(id));
  if (missing.length) {
    return { ok: false, reason: 'War declaration required.', requiredWarCountryIds: missing };
  }
  const legal = plan(
    movementEdgeAllowed(session, army.ownerCountryId, false, required, allowSea), required,
  );
  if (!legal || (!alreadyThere && legal.path.length < 2 && !legal.seaDestination && !crossing)) {
    return { ok: false, reason: 'No legal route to that location.' };
  }
  for (const countryId of required) declareTreatyWar(session.state, army.ownerCountryId, countryId, session.wallTimeMs);
  if (army.air?.mode === 'truck') army.air.truckBaseId = truckBase?.id;
  const edge = occupiedEdge(session, army);
  army.edge = edge;
  if (alreadyThere && target?.kind !== 'army') {
    army.order = null;
    army.suspendedOrder = null;
    if (army.status === 'moving') army.status = 'idle';
    return { ok: true, nodes: 0 };
  }
  if (crossing) {
    // Continue to the destination port or retrace the same sea leg to its
    // origin. Retargeting keeps the current position and the original cargo.
    army.navalCrossing = legal.continuesCrossing ? { ...crossing, returningToAnchor: false }
      : { ...crossing, toNodeId: crossing.fromNodeId, returningToAnchor: true };
    army.navalTargetArmyId = null;
  }
  army.airDefenseTargetArmyId = undefined;
  installOrder(
    army, legal.path, legal.destX, legal.destZ, intent,
    target ?? { kind: 'position', x: destX, z: destZ },
    legal.roadDestination,
    legal.seaDestination,
    session.state.nextOrderId++,
  );
  return { ok: true, nodes: legal.path.length - 1 };
}

export function issueStop(session: SimContext, armyId: string): boolean {
  const army = session.state.armies[armyId];
  if (!army) return false;
  ensureArmyRuntimeState(army);
  if (army.upgrade || army.status === 'engaged' || army.status === 'retreating'
    || army.status === 'embarking' || army.status === 'disembarking') return false;
  if (army.air && army.air.mode !== 'truck') return stopAirOperations(army);
  army.airDefenseTargetArmyId = undefined;
  if (army.air) army.air.truckBaseId = undefined;
  if (army.status === 'atSea') {
    army.order = null;
    army.suspendedOrder = null;
    army.navalRoute = [];
    army.navalTargetArmyId = null;
    if (army.artillery) {
      army.artillery.targetArmyId = null;
      army.artillery.manualTarget = false;
    }
    return true;
  }
  army.edge = occupiedEdge(session, army);
  army.order = null;
  army.suspendedOrder = null;


  if (army.status === 'moving') army.status = 'idle';
  return true;
}
