import {
  armyUpgradeQuote, computeArmyIntelligence, friendlyVisionSources, projectArmyView, sharesVision,
  currentMovementLeg, remainingOrderTravelHours, legalRetreatPaths, unitType, buildOptions, producibleUnits,
  activeMovementWait, delayUnavailable,
  provinceHourlyOutput, marketFillableAmount, treatyQuotesFor,
  unitProductionWorkRate, provinceQueueLimitReason,
  GAME_PACE, initialTechnologyLevels,
  type GameState, type LandGraph, type SimulationSpeeds, type WorldData
} from '@ironfronts/game-core';
import type { PlayerProjection, PublicCountry } from '@ironfronts/protocol';

import { compactOrderPolyline, orderRouteForClient, rallyRouteForClient, retreatExitsForClient, roadRouteForClient } from './projection-routes';
import { projectTerritory } from './territorial-profile';
import { projectNationalPower } from './national-power';
import { wrappedDistance } from '../../../src/game/geometry';
import { SpatialIndex } from '../../../src/game/spatial-index';

export { bearingLabel, orderRouteForClient, rallyRouteForClient, retreatExitsForClient, roadRouteForClient } from './projection-routes';
export { diffProjection } from './projection-delta';

const provinceCentersByWorld = new WeakMap<WorldData, SpatialIndex<{ id: number; x: number; z: number }>>();

function closeReconProvinces(world: WorldData, sources: ReturnType<typeof friendlyVisionSources>): Set<number> {
  const provinces = new Set<number>();
  if (!sources.length) return provinces;
  let centers = provinceCentersByWorld.get(world);
  if (!centers) {
    centers = new SpatialIndex(world.provinces.map(({ id, center: [x, z] }) => ({ id, x, z })), world.width);
    provinceCentersByWorld.set(world, centers);
  }
  for (const source of sources) {
    for (const { id } of centers.query(source.x, source.z, Math.sqrt(source.innerSq))) provinces.add(id);
  }
  return provinces;
}

export function projectFor(
  state: GameState, world: WorldData, graph: LandGraph, viewerCountryId: number,
  gameHoursPerRealSecond = 1 / 3_600, sampledAtEpochMs = Date.now(),
  speeds?: SimulationSpeeds,
): PlayerProjection {
  const movementRate = speeds ? GAME_PACE.clock.simulationHoursPerRealSecond * speeds.movement : gameHoursPerRealSecond;
  const combatRate = speeds ? GAME_PACE.clock.simulationHoursPerRealSecond * speeds.combat : gameHoursPerRealSecond;
  const territory = projectTerritory(state, world);
  const countries: Record<number, PublicCountry> = {};
  for (const country of Object.values(state.countries)) {
    const nationalTerritory = territory.countries.get(country.id);
    const controlled = world.provinces.filter((province) => state.provinceOwners[province.id] === country.id);
    const record = state.combatRecords?.countries[country.id];
    countries[country.id] = {
      id: country.id,
      name: country.name,
      color: country.color,
      controller: country.controller,
      territory: nationalTerritory,
      power: projectNationalPower(state, country.id, controlled),
      combatRecord: record ? { ...record } : { kills: 0, deaths: 0 },
    };
  }
  const ownProvince = (id: number): boolean => state.provinceOwners[id] === viewerCountryId;
  const privateMap = <T>(source: Record<number, T>): Record<number, T> => Object.fromEntries(
    Object.entries(source).filter(([id]) => ownProvince(Number(id))),
  ) as Record<number, T>;
  const sources = state.fogOfWar ? friendlyVisionSources(state, world, viewerCountryId) : [];
  const intelligence = computeArmyIntelligence(state, world, viewerCountryId, sources);
  const armyVision = new Map(sources.filter(source => source.armyId !== undefined && source.revealLevel === undefined).map(source =>
    [source.armyId, { inner: Math.sqrt(source.innerSq), outer: Math.sqrt(source.outerSq) }] as const,
  ));
  const armies = Object.fromEntries(Object.keys(state.armies).flatMap((armyId) => {
    const army = projectArmyView(
      state, world, viewerCountryId, armyId, intelligence, combatRate,
    );
    if (!army) return [];
    const queue = army.own ? state.armies[army.id]?.queuedOrders : undefined;
    let projected: import('@ironfronts/protocol').ProjectedArmy = army.own ? { ...army, queuedOrders: queue?.map(order => ({ ...order })) ?? [], queuedOrderError: state.armies[army.id]?.queuedOrderError ?? null } : army;
    if (army.own) {
      const source = state.armies[army.id];
      projected = { ...projected, upgradeQuote: armyUpgradeQuote({state}, source), upgrade: source.upgrade ? { remainingHours: source.upgrade.remainingHours, totalHours: source.upgrade.totalHours } : null };
      if (army.composition?.airMode === 'airborne' && army.moveOrder && movementRate > 0) {
        const { x, z } = army.moveOrder;
        const durationMs = wrappedDistance(army.x, army.z, x, z, world.width)
          / (Math.max(1, army.composition.speed) * movementRate) * 1000;
        projected = { ...projected, motion: { targetX: x, targetZ: z, durationMs, sampledAtEpochMs },
          arrival: { remainingMs: durationMs, sampledAtEpochMs, travelRemainingMs: durationMs } };
      }
    }
    if (graph && army.own && army.status === 'engaged') {
      projected = {
        ...projected,
        legalRetreatExits: retreatExitsForClient(
          legalRetreatPaths({ state, world, graph }, army.id), graph, world.width, army.x, army.z,
        ),
      };
    }
    // Own orders carry their remaining world-space route, including roads and
    // water waypoints outside the viewer's current vision.
    if (graph && army.own) {
      const source = state.armies[army.id];
      const order = source.order ?? source.suspendedOrder;
      const returnAnchor = source.navalCrossing?.returningToAnchor
        ? { x: graph.nodeX[source.graphNodeId], z: graph.nodeZ[source.graphNodeId] } : undefined;
      if (order) {
        const roadRoute = !source.navalRoute?.length && !order.seaDestination && !returnAnchor
          ? roadRouteForClient(order, graph, source.graphNodeId, source.edge) : null;
        const route = source.navalRoute?.length ? [{ x: army.x, z: army.z }, ...source.navalRoute]
          : orderRouteForClient(order, graph, army.x, army.z, source.edge, returnAnchor, source.graphNodeId);
        projected = {
          ...projected,
          ...(roadRoute && roadRoute.every(({ edgeId }) => edgeId < (world.roadNetwork?.edges.length ?? Infinity))
            ? { moveRoadRoute: roadRoute } : {}),
          ...(route ? { moveRoute: compactOrderPolyline(route, world.width) } : {}),
          moveIntent: order.intent,
        };
      }
    }
    if (graph && army.status !== 'unknown' && movementRate > 0) {
      const source = state.armies[army.id];
      const ctx = { state, world, graph };
      const wait = activeMovementWait(source.order ?? source.suspendedOrder, sampledAtEpochMs);
      const remainingTravelHours = source?.order && army.own
        ? remainingOrderTravelHours(ctx, source) : null;
      if (army.own) {
        const order = source.order ?? source.suspendedOrder;
        const destinationId = order?.target?.kind === 'province' ? order.target.provinceId
          : order ? world.provinceAt(order.destX, order.destZ) : -1;
        projected = { ...projected, movementDelay: {
          orderSerial: order?.serial, unavailable: delayUnavailable(ctx, source, remainingTravelHours),
          ...(order && { destinationProvinceId: destinationId }),
          ...(wait && { wait }),
        } };
      }
      if (remainingTravelHours !== null && Number.isFinite(remainingTravelHours)) {
        const travelRemainingMs = Math.max(0, Math.ceil(remainingTravelHours / movementRate * 1_000));
        const arrivalSample = wait?.scheduledAtEpochMs ?? sampledAtEpochMs;
        projected = {
          ...projected,
          arrival: {
            travelRemainingMs,
            remainingMs: travelRemainingMs + (wait ? wait.resumeAtEpochMs - arrivalSample : 0),
            sampledAtEpochMs: arrivalSample,
          },
        };
      }
      if (source?.navalCrossing
        && (source.status === 'embarking' || source.status === 'disembarking')) {
        projected = {
          ...projected,
          navalPhase: {
            kind: source.status,
            durationMs: GAME_PACE.movement.navalDwellHours / movementRate * 1_000,
            remainingMs: Math.max(0, source.navalCrossing.hoursRemaining / movementRate * 1_000),
            sampledAtEpochMs,
          },
        };
      }
      const leg = wait ? null : currentMovementLeg(ctx, source);
      if (leg && leg.worldUnitsPerGameHour > 0) {
        const returnAnchor = source?.navalCrossing?.returningToAnchor
          ? { x: graph.nodeX[source.graphNodeId], z: graph.nodeZ[source.graphNodeId] } : undefined;
        const route = source?.navalRoute?.length ? [{x:source.x,z:source.z}, {...source.navalRoute[0]}] : returnAnchor ? [{ x: source!.x, z: source!.z }, returnAnchor]
          : !source!.order?.path.length && !source!.order?.seaDestination ? undefined
          : orderRouteForClient(
            { path: source!.order.path.length ? [source!.order.path[0]] : [],
              ...(source!.order.seaDestination && !source!.order.path.length
                ? { seaDestination: source!.order.seaDestination } : {}),
              ...(source!.order.path.length === 1 && source!.order.roadDestination
                ? { roadDestination: source!.order.roadDestination } : {}) },
            graph, source!.x, source!.z, source!.edge, undefined, source!.graphNodeId,
          ) ?? undefined;
        projected = {
          ...projected,
          motion: {
            sampledAtEpochMs, generation: state.clock.generation ?? 0,
            targetX: leg.targetX,
            targetZ: leg.targetZ,
            progress: (source!.order?.edgeProgress ?? 0) + leg.distance > 0
              ? Math.min(1, Math.max(0,
                (source!.order?.edgeProgress ?? 0) / ((source!.order?.edgeProgress ?? 0) + leg.distance),
              )) : 1,
            route,
            durationMs: leg.distance / (leg.worldUnitsPerGameHour * movementRate) * 1_000,
          },
        };
      }
    }
    const vision = armyVision.get(armyId);
    return [[army.id, vision ? { ...projected, vision } : projected]];
  }));
  const own = state.countries[viewerCountryId];
  const owned = world.provinces.filter((province) => state.provinceOwners[province.id] === viewerCountryId);
  const provinceActions = Object.fromEntries(owned.map((province) => {
    const context = { state, world, graph };
    const trainingOptions = producibleUnits(context, province.id, viewerCountryId);
    const trainingLimit = provinceQueueLimitReason('training', state.productionQueues[province.id]?.length ?? 0);
    return [province.id, {
      production: trainingOptions.map(id => {
        const unit = unitType(id);
        const affordable = Object.entries(unit.buildCost).every(([key, value]) => (own?.stockpile[key as keyof typeof own.stockpile] ?? 0) >= (value ?? 0));
        return { unitTypeId: unit.id, available: !trainingLimit, affordable,
          workRate: unitProductionWorkRate(context, province.id, unit.id),
          reason: trainingLimit ?? (affordable ? undefined : 'Insufficient resources.') };
      }),
      construction: buildOptions(context, province.id, viewerCountryId).map(option => ({
        buildingId: option.id, available: !option.reason, affordable: option.affordable,
        targetTier: option.targetTier, reason: option.reason,
      })),
      constructionWorkRate: state.provinceEconomies?.[province.id]?.constructionCapacity ?? 1,
      canSetRally: Boolean(graph), ...(!graph ? { rallyReason: 'Movement network unavailable.' } : {}),
      // Anti-snowball economy penalty (see economy.ts) — surfaced here so the
      // player can see *why* a captured city's output is discounted.
      occupied: world.provinceOwner(province.id) !== 0 && world.provinceOwner(province.id) !== viewerCountryId,
    }];
  }));
  const capitalId = world.countries.find((country) => country.id === viewerCountryId)?.capitalProvinceId;
  const capital = world.provinces.find((province) => province.id === capitalId) ?? owned[0];
  const diplomacy = {
    messages: Object.values(state.diplomacyMessages ?? {})
      .filter((message) => message.fromCountryId === viewerCountryId || message.toCountryId === viewerCountryId)
      .map((message) => ({ ...message }))
      .sort((a, b) => a.sentAtTick - b.sentAtTick || a.id.localeCompare(b.id)),
    proposals: Object.values(state.diplomacyProposals ?? {})
      .filter((proposal) => proposal.fromCountryId === viewerCountryId || proposal.toCountryId === viewerCountryId)
      .map((proposal) => ({ ...proposal }))
      .sort((a, b) => a.createdAtTick - b.createdAtTick || a.id.localeCompare(b.id)),
    tradeProposals: Object.values(state.resourceTradeProposals ?? {})
      .filter((proposal) => proposal.fromCountryId === viewerCountryId || proposal.toCountryId === viewerCountryId)
      .map((proposal) => ({ ...proposal }))
      .sort((a, b) => a.createdAtTick - b.createdAtTick || a.id.localeCompare(b.id)),
    treaties: Object.values(state.treaties ?? {}).filter(treaty => treaty.fromCountryId === viewerCountryId || treaty.toCountryId === viewerCountryId),
    treatyQuotes: treatyQuotesFor(state, world, viewerCountryId),
  };
  const scoutedProvinces = closeReconProvinces(world, sources);
  const provinceBuildings: PlayerProjection['provinceBuildings'] = {};
  const provinceBuildingCounts: NonNullable<PlayerProjection['provinceBuildingCounts']> = {};
  for (const { id } of world.provinces) {
    const buildings = state.provinceBuildings[id];
    const count = Object.values(buildings ?? {}).filter(level => level > 0).length;
    if (count) provinceBuildingCounts[id] = count;
    if (!state.fogOfWar || ownProvince(id) || scoutedProvinces.has(id)) {
      scoutedProvinces.add(id);
      // A disclosed empty record distinguishes an empty province from unknown intel.
      provinceBuildings[id] = buildings ?? { barracks: 0, tankPlant: 0, ordnance: 0, missileSite: 0 };
    }
  }
  const provinceEconomies = Object.fromEntries(Object.entries(state.provinceEconomies ?? {}).flatMap(([id, economy]) => {
    if (!economy.resource) return [];
    const output = provinceHourlyOutput(state, world, Number(id));
    return [[id, { resource: economy.resource, funds: output.funds * 24,
      manpower: output.manpower * 24, amount: output[economy.resource] * 24 }]];
  }));
  function knownQueues<T, P>(source: Record<number, T[]>, project: (order: T, provinceId: number) => P) {
    return Object.fromEntries(Object.entries(source).flatMap(([id, queue]) => {
      const provinceId = Number(id);
      return scoutedProvinces.has(provinceId) ? [[id, queue.map(order => project(order, provinceId))]] : [];
    }));
  }
  const productionQueues = knownQueues(state.productionQueues,
    ({ id, ownerCountryId, unitTypeId, progressWork, totalWork, progressHours, totalHours }, provinceId) => ({
      id, ownerCountryId, unitTypeId, progressWork, totalWork, progressHours, totalHours,
      workRate: unitProductionWorkRate({ state, world, graph }, provinceId, unitTypeId),
    }));
  const constructionQueues = knownQueues(state.constructionQueues,
    ({ id, ownerCountryId, buildingId, targetTier, progressWork, totalWork, progressHours, totalHours }, provinceId) => ({
      id, ownerCountryId, buildingId, targetTier, progressWork, totalWork, progressHours, totalHours,
      workRate: state.provinceEconomies?.[provinceId]?.constructionCapacity ?? 1,
    }));
  const projection = structuredClone({
    timeline: { elapsedSeconds: state.clock.gameTimeHours * 3_600, speed: gameHoursPerRealSecond * 3_600,
      sampledAtEpochMs, generation: state.clock.generation ?? 0, speeds },
    simulationTick: state.simulationTick,
    viewerCountryId,
    visionCountryIds: state.fogOfWar
      ? Object.values(state.countries).filter(country => sharesVision(state, viewerCountryId, country.id)).map(country => country.id)
      : null,
    startCamera: homelandCamera(
      owned.map((province) => province.center),
      capital?.center ?? null,
      world.width, world.height,
    ),
    countries,
    campaignProfile: { landProvinces: territory.landProvinces, rankedCountries: territory.rankedCountries,
      combatStartedAtTick: state.combatRecords?.startedAtTick },
    provinceOwners: { ...state.provinceOwners },
    provinceBuildings,
    provinceActions,
    productionQueues,
    constructionQueues,
    rallyPoints: graph
      ? Object.fromEntries(Object.entries(privateMap(state.rallyPoints)).map(([id, point]) => [
        id, { ...point, route: rallyRouteForClient(world, graph, Number(id), point, state, viewerCountryId) ?? undefined },
      ]))
      : privateMap(state.rallyPoints),
    armies,
    ownCountry: own ? {
      id: own.id, name: own.name, color: own.color, controller: own.controller,
      power: projectNationalPower(state, own.id, owned),
      stockpile: { ...own.stockpile }, income: { ...own.income }, industryCapacity: own.industryCapacity,
      stockpileCap: own.stockpileCap ? { ...own.stockpileCap } : undefined,
      marketReserved: own.marketReserved,
      upkeep: { ...(own.upkeep ?? {}) }, netIncome: { ...(own.netIncome ?? {}) },
      coverage: { ...(own.coverage ?? {}) }, reserveHours: { ...(own.reserveHours ?? {}) },
      shortages: structuredClone(own.shortages ?? {}),
      warheads: Math.floor(own.warheads ?? 0),
      technologies: own.technologies ?? initialTechnologyLevels(),
      researchSlots: (own.researchSlots ?? [own.research ?? null, null]).map((research) =>
        research ? { ...research } : null),
    } : null,
    relations: { ...state.relations },
    weather: state.weather ? { ...state.weather } : undefined,
    diplomacy,
    marketOrders: Object.fromEntries(Object.values(state.market?.orders ?? {}).flatMap((order) => {
      const maker = state.countries[order.countryId];
      return maker ? [[order.id, { ...order, fillable: marketFillableAmount(maker, order) }]] : [];
    })),
    marketSummary: { prices: state.market?.prices ?? {}, history: state.market?.history[viewerCountryId] ?? [] },
  });
  // These public values are built for the snapshot and do not reference live state.
  return { ...projection, provinceEconomies, provinceBuildingCounts };
}

/**
 * Frame the player's whole homeland at spawn, not just the capital: centre on
 * the owned-province centroid (nudged toward the capital so it stays in shot)
 * and pull the camera back to fit the homeland's larger axis. Handles the
 * world-x seam by unwrapping every province around an anchor. Falls back to the
 * capital, then the map centre, when a country holds no provinces.
 */
export function homelandCamera(
  ownedCenters: ReadonlyArray<readonly [number, number] | readonly number[]>,
  capitalCenter: readonly number[] | null,
  worldWidth: number, worldHeight: number,
): { x: number; z: number; distance: number } {
  if (!ownedCenters.length) {
    return capitalCenter
      ? { x: capitalCenter[0], z: capitalCenter[1], distance: 1_600 }
      : { x: worldWidth / 2, z: worldHeight / 2, distance: 3_000 };
  }
  const anchorX = capitalCenter?.[0] ?? ownedCenters[0][0];
  const unwrap = (x: number): number => {
    let d = x - anchorX;
    if (d > worldWidth / 2) d -= worldWidth;
    else if (d < -worldWidth / 2) d += worldWidth;
    return anchorX + d;
  };
  let sumX = 0;
  let sumZ = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const center of ownedCenters) {
    const ux = unwrap(center[0]);
    sumX += ux;
    sumZ += center[1];
    minX = Math.min(minX, ux);
    maxX = Math.max(maxX, ux);
    minZ = Math.min(minZ, center[1]);
    maxZ = Math.max(maxZ, center[1]);
  }
  const centroidX = sumX / ownedCenters.length;
  const centroidZ = sumZ / ownedCenters.length;
  // Keep the capital comfortably in frame by biasing the look-at toward it.
  const x = capitalCenter ? centroidX * 0.68 + unwrap(capitalCenter[0]) * 0.32 : centroidX;
  const z = capitalCenter ? centroidZ * 0.68 + capitalCenter[1] * 0.32 : centroidZ;
  const span = Math.max(maxX - minX, maxZ - minZ);
  const distance = Math.min(4_200, Math.max(1_100, span * 0.95 + 700));
  return {
    x: ((x % worldWidth) + worldWidth) % worldWidth,
    z, distance,
  };
}
