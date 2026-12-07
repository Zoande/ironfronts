import type { SimContext } from '../sim-context';
import type { EdgeAllowed, RoadSegment } from './pathfind';
import { relationOf } from '../game-state';
import { hasPassage } from '../diplomacy/treaty-effects';
import { warDeclarationBlock } from '../diplomacy/war';
import { edgeIdBetween, edgePolyline } from './graph';
import { canAiEnterProvince, canAiUseSeaAgainst } from '../ai/invasion-policy';
import { occupiedEdge, routeLeg } from './position';
import type { ArmyStack, MoveOrder } from '../units/army';
import { countryTransportLevel } from '../naval/transport';

const EDGE_SAMPLE_DISTANCE = 18;
const edgeProvinceCache = new WeakMap<object, Map<string, number[]>>();

function edgeProvinceIds(session: SimContext, from: number, to: number, segment?: RoadSegment): number[] {
  const { graph, world } = session;
  const cache = segment ? undefined : (edgeProvinceCache.get(graph) ?? new Map<string, number[]>());
  if (cache) edgeProvinceCache.set(graph, cache);
  const key = `${from}:${to}`;
  const cached = cache?.get(key);
  if (cached) return cached;
  const edgeId = segment?.edgeId ?? edgeIdBetween(graph, from, to);
  const points = edgeId >= 0 ? edgePolyline(graph, edgeId, from, segment?.startDistance, segment?.endDistance) : [
    { x: graph.nodeX[from], z: graph.nodeZ[from] }, { x: graph.nodeX[to], z: graph.nodeZ[to] },
  ];
  const ids = points.length ? [world.provinceAt(points[0].x, points[0].z)] : [];
  for (let p = 1; p < points.length; p += 1) {
    const a = points[p - 1], b = points[p];
    let dx = b.x - a.x;
    if (dx > world.width / 2) dx -= world.width;
    else if (dx < -world.width / 2) dx += world.width;
    const dz = b.z - a.z;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / EDGE_SAMPLE_DISTANCE));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const provinceId = world.provinceAt(a.x + dx * t, a.z + dz * t);
      if (provinceId !== ids.at(-1)) ids.push(provinceId);
    }
  }
  cache?.set(key, ids);
  return ids;
}

function countriesOnEdge(session: SimContext, from: number, to: number, segment?: RoadSegment): number[] {
  const countries = new Set<number>();
  const provinces = edgeProvinceIds(session, from, to, segment);
  // An army already on the road can leave its current province. Count every province it enters.
  const first = segment && segment.startDistance > 0 && provinces.length > 1 ? 1 : 0;
  for (let i = first; i < provinces.length; i += 1) {
    const countryId = session.state.provinceOwners[provinces[i]] ?? 0;
    if (countryId > 0) countries.add(countryId);
  }
  return [...countries];
}

/** Also used while looking for routes that would require declaring a war. */
export function invasionEdgeAllowed(session: SimContext, countryId: number, allowSea = true): EdgeAllowed {
  const country = session.state.countries[countryId];
  const ai = country?.controller === 'ai';
  const canEmbark = allowSea && countryTransportLevel(country) > 0;
  if (!ai && canEmbark) return () => true;
  return (from, to, segment) => {
    const { state, world, graph } = session;
    if (graph.seaAdjacency[from]?.includes(to)) {
      if (!canEmbark) return false;
      const province = world.provinceAt(graph.nodeX[to], graph.nodeZ[to]);
      return canAiEnterProvince(session, countryId, province)
        && canAiUseSeaAgainst(session, countryId, state.provinceOwners[province] ?? 0);
    }
    if (!ai) return true;
    // Let a stack leave its current province, including after a change of owner.
    const provinces = edgeProvinceIds(session, from, to, segment);
    for (let i = 1; i < provinces.length; i += 1) {
      if (!canAiEnterProvince(session, countryId, provinces[i])) return false;
    }
    return true;
  };
}

/** Edge predicate used by movement, pursuit, and friendly-only retreat routing. */
export function movementEdgeAllowed(
  session: SimContext, countryId: number, friendlyOnly = false,
  prospectiveWars: ReadonlySet<number> = new Set(), allowSea = true,
): EdgeAllowed {
  const invasionAllowed = invasionEdgeAllowed(session, countryId, allowSea);
  return (from, to, segment) => invasionAllowed(from, to, segment)
    && countriesOnEdge(session, from, to, segment).every((ownerId) => (
    hasPassage(session.state, countryId, ownerId) || (!friendlyOnly && (
      relationOf(session.state, countryId, ownerId) === 'war'
      || (prospectiveWars.has(ownerId) && !warDeclarationBlock(session.state, countryId, ownerId))
    ))
  ));
}

export function warsRequiredForPath(
  session: SimContext, army: ArmyStack, path: readonly number[], destination?: MoveOrder['roadDestination'],
): number[] {
  const countryId = army.ownerCountryId;
  const occupied = occupiedEdge(session, army);
  const required = new Set<number>();
  for (let i = 1; i < path.length; i += 1) {
    const to = path[i];
    const leg = routeLeg(session.graph, path[i - 1], to, i === 1 ? occupied : null,
      i === path.length - 1 ? destination : undefined);
    for (const ownerId of countriesOnEdge(session, leg.from, to, leg.segment)) {
      const relation = relationOf(session.state, countryId, ownerId);
      if (relation !== 'war' && !hasPassage(session.state, countryId, ownerId)) {
        required.add(ownerId);
      }
    }
  }
  return [...required].sort((a, b) => a - b);
}

