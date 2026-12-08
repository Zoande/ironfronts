import type { SimContext } from '../sim-context';
import { armyCamouflageLevel, type ArmyStack, type ArmyStatus, type MoveOrder } from '../units/army';
import { wrappedDeltaX, wrappedDistance, wrapX } from '../geometry';
import type { LandGraph } from './graph';
import { GAME_PACE } from '../pacing';
import { STRATEGIC_MOVEMENT_SCALE } from './speed';
import {
  activeTransportStats, beginTransportManifestation, countryTransportLevel, endTransportManifestation,
} from '../naval/transport';
import { canAiEnterProvince, canAiTakeSeaRoute } from '../ai/invasion-policy';
import { invasionEdgeAllowed } from './policy';
import { navalCamouflagedContact } from '../combat/contact';
import { orderedProvinceAttack } from '../combat/targeting';
import type { SpatialIndex } from '../spatial-index';

/** Thirty real minutes each to embark and disembark on the authoritative 1x timeline. */
export const NAVAL_DWELL_HOURS = GAME_PACE.movement.navalDwellHours;

const combinedGraphCache = new WeakMap<LandGraph, LandGraph>();

/** A routable view used only when a land-only route cannot reach the destination. */
export function combinedGraph(graph: LandGraph): LandGraph {
  const cached = combinedGraphCache.get(graph);
  if (cached) return cached;
  const adjacency = graph.adjacency.map((list, node) => [...list, ...graph.seaAdjacency[node]]);
  const edgeCost = graph.edgeCost.map((list, node) => [...list, ...graph.seaEdgeCost[node]]);
  const component = new Int32Array(graph.nodeCount).fill(-1);
  const componentSize: number[] = [];
  const stack: number[] = [];
  for (let seed = 0; seed < graph.nodeCount; seed += 1) {
    if (component[seed] !== -1) continue;
    const componentId = componentSize.length;
    component[seed] = componentId;
    stack.push(seed);
    let size = 0;
    while (stack.length) {
      const current = stack.pop()!;
      size += 1;
      for (const next of adjacency[current]) {
        if (component[next] !== -1) continue;
        component[next] = componentId;
        stack.push(next);
      }
    }
    componentSize.push(size);
  }
  const result: LandGraph = { ...graph, adjacency, edgeCost, component, componentSize };
  combinedGraphCache.set(graph, result);
  return result;
}

export function isSeaEdge(graph: LandGraph, from: number, to: number): boolean {
  return graph.seaAdjacency[from]?.includes(to) ?? false;
}

export function isNavalStatus(status: ArmyStatus): boolean {
  return status === 'embarking' || status === 'atSea' || status === 'disembarking';
}

export function beginNavalCrossing(session: SimContext, army: ArmyStack, targetNode: number): void {
  const country = session.state.countries[army.ownerCountryId];
  if (!army.transport && countryTransportLevel(country) === 0) {
    army.order = null;
    army.retreat = null;
    army.status = 'idle';
    return;
  }
  army.edge = null;
  const underway = army.status === 'atSea' && Boolean(army.transport);
  army.status = underway ? 'atSea' : 'embarking';
  if (!army.transport) beginTransportManifestation(army, country);
  army.navalCrossing = {
    fromNodeId: army.graphNodeId,
    toNodeId: targetNode,
    hoursRemaining: underway ? 0 : NAVAL_DWELL_HOURS,
  };
}

export function beginFinalSeaLeg(session: SimContext, army: ArmyStack): void {
  beginNavalCrossing(session, army, army.graphNodeId);
}

export function returnTransportToAnchor(army: ArmyStack, order: MoveOrder): void {
  const crossing = army.navalCrossing;
  if (!crossing) return;
  order.path.length = 0;
  Object.assign(order, { seaDestination: undefined });
  army.navalCrossing = { ...crossing, toNodeId: crossing.fromNodeId, returningToAnchor: true };
  army.graphNodeId = crossing.fromNodeId;
  army.status = 'atSea';
}

/** Advance one explicit embark, transit, and disembark state machine. */
export function stepNavalCrossing(
  session: SimContext, army: ArmyStack, order: MoveOrder, dtHours: number,
  positions: SpatialIndex<ArmyStack>, heldContacts: Set<string>,
): void {
  let crossing = army.navalCrossing;
  if (!crossing || (crossing.fromNodeId !== crossing.toNodeId
    && !isSeaEdge(session.graph, crossing.fromNodeId, crossing.toNodeId))) {
    army.navalCrossing = null;
    endTransportManifestation(army);
    army.order = null;
    army.status = 'idle';
    return;
  }
  const unloadingAtAnchor = army.status === 'disembarking' && crossing.fromNodeId === crossing.toNodeId;
  if (session.state.countries[army.ownerCountryId]?.controller === 'ai'
    && !crossing.returningToAnchor && !unloadingAtAnchor) {
    const target = order.target;
    const province = target?.kind === 'province' ? target.provinceId : session.world.provinceAt(
      target?.kind === 'army' ? target.lastKnownX : target?.x ?? order.destX,
      target?.kind === 'army' ? target.lastKnownZ : target?.z ?? order.destZ,
    );
    const allowed = canAiEnterProvince(session, army.ownerCountryId, province)
      && canAiTakeSeaRoute(session, army.ownerCountryId, province, target)
      && invasionEdgeAllowed(session, army.ownerCountryId)(crossing.fromNodeId, crossing.toNodeId);
    if (!allowed) {
      // The target or its owner can change after the order is sent. Return to
      // the last anchor under transport rather than landing at a blocked port.
      returnTransportToAnchor(army, order);
      crossing = army.navalCrossing!;
    }
  }
  const finalSeaLeg = crossing.fromNodeId === crossing.toNodeId;
  if (army.status === 'embarking') {
    crossing.hoursRemaining = Math.max(0, crossing.hoursRemaining - dtHours);
    if (crossing.hoursRemaining === 0) army.status = 'atSea';
    return;
  }
  if (army.status === 'atSea') {
    const targetX = finalSeaLeg && !crossing.returningToAnchor
      ? (order.seaDestination?.x ?? session.graph.nodeX[crossing.toNodeId])
      : session.graph.nodeX[crossing.toNodeId];
    const targetZ = finalSeaLeg && !crossing.returningToAnchor
      ? (order.seaDestination?.z ?? session.graph.nodeZ[crossing.toNodeId])
      : session.graph.nodeZ[crossing.toNodeId];
    const remaining = wrappedDistance(
      army.x, army.z, targetX, targetZ, session.world.width,
    );
    // A ship is neither its slowest piece of cargo nor a road vehicle.
    const advance = (activeTransportStats(army)?.speed ?? 0) * dtHours * STRATEGIC_MOVEMENT_SCALE;
    const arrived = remaining <= 1e-9 || advance >= remaining;
    const width = session.world.width;
    const ratio = arrived ? 1 : advance / remaining;
    const point = {
      x: wrapX(army.x + wrappedDeltaX(army.x, targetX, width) * ratio, width),
      z: army.z + (targetZ - army.z) * ratio,
    };
    const contact = navalCamouflagedContact(session, army, point, positions);
    if (contact) {
      order.edgeProgress += wrappedDistance(army.x, army.z, contact.point.x, contact.point.z, width);
      army.x = contact.point.x;
      army.z = contact.point.z;
      heldContacts.add(contact.opponent.id);
      return;
    }
    if (arrived) {
      army.x = targetX;
      army.z = targetZ;
      const remainAtSea = finalSeaLeg && (crossing.returningToAnchor
        ? !order.path.length && !order.seaDestination && session.world.provinceAt(targetX, targetZ) < 0
        : Boolean(order.seaDestination));
      if (remainAtSea) {
        crossing.returningToAnchor = false;
        army.order = null;
        army.status = 'atSea';
        army.retreat = null;
        return;
      }
      army.lastGraphNodeId = army.graphNodeId;
      army.graphNodeId = crossing.toNodeId;
      crossing.returningToAnchor = false;
      if (!finalSeaLeg) order.path.shift();
      order.edgeProgress = 0;
      if (order.path.length && isSeaEdge(session.graph, army.graphNodeId, order.path[0])) {
        beginNavalCrossing(session, army, order.path[0]);
        return;
      }
      if (order.seaDestination && order.path.length === 0) {
        beginFinalSeaLeg(session, army);
        return;
      }
      army.status = 'disembarking';
      crossing.hoursRemaining = NAVAL_DWELL_HOURS;
    } else {
      army.x = point.x;
      army.z = point.z;
      order.edgeProgress += advance;
    }
    return;
  }
  crossing.hoursRemaining = Math.max(0, crossing.hoursRemaining - dtHours);
  if (crossing.hoursRemaining > 0) return;
  endTransportManifestation(army);
  army.navalCrossing = null;
  const captureObjective = orderedProvinceAttack(army) !== undefined && armyCamouflageLevel(army) > 0;
  if (order.path.length || captureObjective) army.status = 'moving';
  else {
    army.order = null;
    army.status = 'idle';
    army.retreat = null;
  }
}
