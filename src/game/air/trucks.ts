import type { SimContext } from '../sim-context';
import type { ArmyStack } from '../units/army';
import { nearestRoadPosition, type RoadPosition } from '../movement/graph';
import { issueMoveOrder } from '../movement/orders';
import { operationalAirbase } from './bases';
import type { AirGroundOrder } from './state';

export const AIRBASE_ROAD_ACCESS = 100;

export function placeAircraftTruck(ctx: SimContext, army: ArmyStack, road: RoadPosition): void {
  const edgeLength = ctx.graph.edges[road.edgeId].length;
  const atStart = road.distanceAlongEdge <= 1e-6;
  const atEnd = edgeLength - road.distanceAlongEdge <= 1e-6;
  Object.assign(army, {
    x: road.x, z: road.z, graphNodeId: atEnd ? road.to : road.from,
    edge: atStart || atEnd ? null : { from: road.from, to: road.to, edgeId: road.edgeId, distanceAlongEdge: road.distanceAlongEdge },
    status: 'idle', order: null, suspendedOrder: null, retreat: null, lastGraphNodeId: null,
  });
  army.air = { mode: 'truck' };
}

export function startTruckMove(ctx: SimContext, army: ArmyStack, destination: AirGroundOrder) {
  const road = nearestRoadPosition(ctx.graph, army.x, army.z, AIRBASE_ROAD_ACCESS, -1,
    (x, z) => ctx.state.provinceOwners[ctx.world.provinceAt(x, z)] === army.ownerCountryId);
  if (!road) return { ok: false, reason: 'There is no friendly road near this airbase.' };
  const previous = { ...army };
  placeAircraftTruck(ctx, army, road);
  const result = issueMoveOrder(ctx, army.id, destination.x, destination.z, 'move', undefined, destination.confirmed,
    [ctx.state.provinceOwners[ctx.world.provinceAt(destination.x, destination.z)] ?? 0]);
  if (!result.ok) Object.assign(army, previous);
  return result;
}

export function truckDestinationBase(ctx: SimContext, army: ArmyStack, x: number, z: number) {
  return operationalAirbase(ctx, army.ownerCountryId, ctx.world.provinceAt(x, z));
}
