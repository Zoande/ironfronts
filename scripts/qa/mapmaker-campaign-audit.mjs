/** Compare a generated campaign with its locally compiled baseline. */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [candidate, baseline, outputDirectory] = process.argv.slice(2);
if (!candidate || !outputDirectory) throw new Error('Provide the candidate package, reference package and output directory');
const sourceManifest = JSON.parse(await readFile(join(candidate, 'world.json'), 'utf8'));
const worldCampaign = sourceManifest.world.wrapX;
process.env.MAP_KIND = worldCampaign ? 'world' : 'europe';
const { GameRuntime } = await import('../../apps/game-server/src/runtime.ts');
const { loadWorld } = await import('../../apps/game-server/src/world-loader.ts');
const { computeUpkeep, UPKEEP_RESOURCES } = await import('../../src/game/economy/shortages.ts');
const { buildOptions } = await import('../../src/game/construction.ts');
const { nearestNode } = await import('../../src/game/movement/graph.ts');
const { isSeaEdge, combinedGraph } = await import('../../src/game/movement/naval.ts');
const { shortestPaths } = await import('../../src/game/movement/pathfind.ts');
const { movementEdgeTravelCost, remainingOrderTravelHours } = await import('../../src/game/movement/speed.ts');

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = p => {
    const index = (sorted.length - 1) * p;
    const i = Math.floor(index);
    return sorted.length ? sorted[i] + (sorted[Math.ceil(index)] - sorted[i]) * (index - i) : null;
  };
  return { count: values.length, p10: at(.1), p50: at(.5), p90: at(.9) };
}

function roster(world, sourceUrban) {
  const totals = new Map(world.countries.map(country => [country.id, { country: country.name, provinces: 0, cities: 0 }]));
  for (const province of world.provinces) {
    const row = totals.get(world.provinceOwner(province.id));
    if (!row) continue;
    row.provinces++;
    row.cities += Number(sourceUrban ? sourceUrban.has(province.id) : province.urban);
  }
  return [...totals.values()].sort((a, b) => a.country.localeCompare(b.country, 'en'));
}

function territoryComparison(candidateWorld, referenceWorld) {
  const names = new Map(referenceWorld.countries.map((country, i) => [country.name, i + 1]));
  const ids = world => new Map(world.countries.map(country => [country.id, names.get(country.name) ?? -1]));
  assert.deepEqual([candidateWorld.width, candidateWorld.height], [referenceWorld.width, referenceWorld.height]);
  const candidateNames = ids(candidateWorld), referenceNames = ids(referenceWorld);
  const totals = Array.from({ length: names.size + 1 }, () => ({ candidate: 0, reference: 0, common: 0 }));
  let landUnion = 0, landIntersection = 0, matchingOwnership = 0;
  const cellSize = worldCampaign ? 9 : 5;
  for (let z = cellSize / 2; z < referenceWorld.height; z += cellSize) for (let x = cellSize / 2; x < referenceWorld.width; x += cellSize) {
    const a = candidateNames.get(candidateWorld.provinceOwner(candidateWorld.provinceAt(x, z))) ?? 0;
    const b = referenceNames.get(referenceWorld.provinceOwner(referenceWorld.provinceAt(x, z))) ?? 0;
    if (a > 0) totals[a].candidate++;
    if (b > 0) totals[b].reference++;
    landUnion += Number(Boolean(a || b));
    landIntersection += Number(Boolean(a && b));
    if (a > 0 && a === b) {
      totals[a].common++;
      matchingOwnership++;
    }
  }
  return { cellSize, landIntersectionOverUnion: landIntersection / landUnion,
    matchingOwnershipShareOfLand: matchingOwnership / landUnion,
    countryAreas: [...names].map(([country, offset]) => {
      const { candidate, reference, common } = totals[offset];
      return { country, areaRatio: candidate / reference, overlap: common / (candidate + reference - common) };
    }) };
}

function inspect(packageData) {
  const { world } = packageData;
  const runtime = new GameRuntime(world);
  const { state, graph } = runtime.session;
  const upkeep = computeUpkeep(state);
  const provinceNodes = new Map(world.provinces.map(p => [p.id, nearestNode(graph, ...p.center, 30)]));
  const eligible = runtime.lobby().countries.filter(c => runtime.session.diagnostics.eligibleCountryIds.includes(c.id));
  const compiledGraph = combinedGraph(graph);
  const landComponents = new Set([...provinceNodes.values()].filter(node => node >= 0).map(node => graph.component[node]));
  const reachable = shortestPaths(compiledGraph, [...provinceNodes.values()].find(node => node >= 0) ?? -1).distance;
  const movementConnectivity = {
    landComponents: landComponents.size,
    provincesReachableByLandOrSea: [...provinceNodes.values()].filter(node => Number.isFinite(reachable[node])).length,
    seaEdges: graph.seaAdjacency.reduce((sum, neighbors) => sum + neighbors.length, 0) / 2,
    majorLandReachabilityShare: null,
  };
  const badSpawns = Object.values(state.armies).filter(a => world.provinceOwner(world.provinceAt(a.x, a.z)) !== a.ownerCountryId);
  const capitals = new Map(world.countries.map(country => [country.id, provinceNodes.get(country.capitalProvinceId)]));
  const powers = eligible.map(country => {
    const provinces = world.provinces.filter(p => world.provinceOwner(p.id) === country.id);
    const center = capitals.get(country.id);
    const travel = shortestPaths(compiledGraph, center ?? -1).distance;
    const foreign = world.provinces.filter(p => world.provinceOwner(p.id) !== country.id && p.urban);
    const finite = foreign.flatMap(p => {
      const time = travel[provinceNodes.get(p.id)];
      return Number.isFinite(time) ? [time] : [];
    }).sort((a, b) => a - b);
    const ownedMilitary = Object.values(state.armies).filter(a => a.ownerCountryId === country.id);
    const hours = ownedMilitary[0] && shortestPaths(compiledGraph, center ?? -1, undefined,
      movementEdgeTravelCost(runtime.session, ownedMilitary[0], compiledGraph)).distance;
    const foreignHours = hours ? foreign.map(p => hours[provinceNodes.get(p.id)]).filter(Number.isFinite).sort((a, b) => a - b) : [];
    return {
      country: country.name,
      provinces: provinces.length,
      cities: provinces.filter(p => p.urban).length,
      population: provinces.reduce((sum, p) => sum + p.population, 0),
      grossIncome: state.countries[country.id].income,
      openingArmies: ownedMilitary.length,
      nearestForeignCityDistance: finite[0] ?? null,
      fifthForeignCityDistance: finite[4] ?? null,
      nearestForeignCityPlannerHours: foreignHours[0] ?? null,
      fifthForeignCityPlannerHours: foreignHours[4] ?? null,
      ownedProvincesLandReachable: center === undefined ? 0
        : provinces.filter(p => graph.component[provinceNodes.get(p.id)] === graph.component[center]).length,
    };
  });
  movementConnectivity.majorLandReachabilityShare = stats(powers.map(power => power.ownedProvincesLandReachable / power.provinces));
  const cities = world.provinces.filter(p => p.urban);
  const deficient = runtime.lobby().countries.flatMap(country => UPKEEP_RESOURCES.filter(resource =>
    (upkeep.get(country.id)?.[resource] ?? 0) > state.countries[country.id].income[resource])
    .map(resource => ({ country: country.name, resource })));
  const industryFailures = cities.filter(p => !buildOptions(runtime.session, p.id, world.provinceOwner(p.id))
    .find(item => item.id === 'industry')?.affordable);
  return {
    hash: packageData.hash, anchorFailures: world.provinces.filter(p => world.provinceAt(...p.center) !== p.id).length,
    majorPowers: eligible.length, countries: world.countries.length, provinces: world.provinces.length, urban: cities.length,
    badSpawns: badSpawns.length, industryFailures: industryFailures.length, deficient,
    canonicalRoadDistance: stats(world.roadNetwork?.edges.map(item => item.length) ?? []),
    nearestForeignCityDistance: stats(powers.flatMap(p => p.nearestForeignCityDistance ?? [])),
    fifthForeignCityDistance: stats(powers.flatMap(p => p.fifthForeignCityDistance ?? [])),
    nearestForeignCityPlannerHours: stats(powers.flatMap(p => p.nearestForeignCityPlannerHours ?? [])),
    fifthForeignCityPlannerHours: stats(powers.flatMap(p => p.fifthForeignCityPlannerHours ?? [])),
    majorPopulation: stats(powers.map(p => p.population)), movementConnectivity,
    income: Object.fromEntries(Object.keys(powers[0]?.grossIncome ?? {})
      .map(resource => [resource, stats(powers.map(power => power.grossIncome[resource]))])),
    powers,
  };
}

function landing(packageData, countryName) {
  const { world } = packageData;
  const runtime = new GameRuntime(world);
  const { graph, state } = runtime.session;
  const country = world.countries.find(item => item.name === countryName);
  assert.ok(country && runtime.join('mapmaker-europe-audit', country.id).ok);
  const army = Object.values(state.armies).find(item => item.ownerCountryId === country.id);
  assert.ok(army);
  const component = graph.component[army.graphNodeId];
  const options = world.provinces.filter(p => world.provinceOwner(p.id) === country.id &&
    graph.component[nearestNode(graph, ...p.center, 0.5)] !== component);
  const target = options.sort((a, b) => Math.hypot(a.center[0] - army.x, a.center[1] - army.z)
    - Math.hypot(b.center[0] - army.x, b.center[1] - army.z))[0];
  if (!target) return { status: 'no-owned-offshore-target' };
  const command = runtime.command(country.id, { type: 'moveArmy', armyId: army.id, x: target.center[0], z: target.center[1] });
  const usesSea = army.order?.path.some((node, i, route) => isSeaEdge(graph, i ? route[i - 1] : army.graphNodeId, node));
  if (!command.ok || !usesSea) return { status: 'unroutable-offshore-target', target: target.name, command };
  const estimatedHours = remainingOrderTravelHours(runtime.session, army);
  const states = new Set([army.status]);
  let elapsedHours = 0;
  for (; elapsedHours < 240 && army.order; elapsedHours += 0.25) {
    runtime.session.tick(0.25, { planAi: false });
    states.add(army.status);
  }
  const arrived = army.status === 'idle' && world.provinceAt(army.x, army.z) === target.id;
  return { status: arrived ? 'arrived' : 'incomplete', target: target.name, estimatedHours, elapsedHours, states: [...states] };
}

function expansion(packageData, powers) {
  const { world } = packageData;
  const runtime = new GameRuntime(world);
  const initialState = runtime.session.snapshot();
  const graph = combinedGraph(runtime.session.graph);
  const cityNodes = new Map(world.provinces.filter(province => province.urban)
    .map(province => [province, nearestNode(graph, ...province.center, 1)]));
  return powers.map(power => {
    // No simulation time advances here. Restore the opening state and seat
    // assignments between commands while reusing the immutable movement graph.
    Object.assign(runtime.session.state, structuredClone(initialState));
    runtime.seatsByAccount.clear();
    runtime.accountsByCountry.clear();
    const country = world.countries.find(item => item.name === power.country);
    assert.ok(country && runtime.join('review-' + country.id, country.id).ok);
    const army = Object.values(runtime.session.state.armies).find(item => item.ownerCountryId === country.id);
    assert.ok(army);
    const distances = shortestPaths(graph, army.graphNodeId).distance;
    const cities = [...cityNodes].filter(([province]) => world.provinceOwner(province.id) !== country.id)
      .map(([province, node]) => ({ province, distance: distances[node] }))
      .filter(site => Number.isFinite(site.distance)).sort((a, b) => a.distance - b.distance);
    for (const { province } of cities.slice(0, 5)) {
      const command = { type: 'moveArmy', armyId: army.id, x: province.center[0], z: province.center[1] };
      const plan = runtime.command(country.id, command);
      const confirmedWarCountryIds = plan.requiredWarCountryIds ?? [];
      const result = confirmedWarCountryIds.length
        ? runtime.command(country.id, { ...command, confirmedWarCountryIds }) : plan;
      if (result.ok && army.order) return { country: country.name, target: province.name,
        routeNodes: army.order.path.length, confirmedWars: confirmedWarCountryIds.length };
    }
    return { country: country.name, target: null, routeNodes: 0 };
  });
}

function waterwayTransit(packageData, waterways) {
  const { graph } = new GameRuntime(packageData.world).session;
  const combined = combinedGraph(graph);
  const pointAt = node => [graph.nodeX[node], graph.nodeZ[node]];
  const dxNear = (dx) => graph.wrapX ? dx - Math.round(dx / graph.width) * graph.width : dx;
  const gap = (a, b) => Math.hypot(dxNear(a[0] - b[0]), a[1] - b[1]);
  const closestPoint = ([x, z], [ax, az], [bx, bz]) => {
    const dx = dxNear(bx - ax), dz = bz - az, lengthSquared = dx * dx + dz * dz;
    const fraction = lengthSquared ? Math.max(0, Math.min(1, (dxNear(x - ax) * dx + (z - az) * dz) / lengthSquared)) : 0;
    return [ax + dx * fraction, az + dz * fraction];
  };
  const seaEdges = graph.seaAdjacency.flatMap((neighbors, u) => neighbors.filter(v => v > u).map(v => [u, v]));
  const nearestSeaEdge = endpoint => {
    let best;
    for (const [u, v] of seaEdges) {
      const point = closestPoint(endpoint, pointAt(u), pointAt(v));
      const distance = gap(endpoint, point);
      if ((!best || distance < best.distance) && packageData.world.provinceAt(...point) < 0) best = { u, v, point, distance };
    }
    return best;
  };
  const seaTrace = (start, finish) => {
    if (!start || !finish) return [];
    if (start.u === finish.u && start.v === finish.v) return [start.point, finish.point];
    let best = Infinity, route = [];
    for (const from of [start.u, start.v]) {
      const { distance, parent } = shortestPaths(combined, from, (u, v) => isSeaEdge(graph, u, v));
      for (const to of [finish.u, finish.v]) {
        const length = gap(start.point, pointAt(from)) + distance[to] + gap(pointAt(to), finish.point);
        if (length >= best) continue;
        const trace = [finish.point];
        for (let node = to; node >= 0; node = parent[node]) trace.push(pointAt(node));
        trace.push(start.point);
        best = length;
        route = trace;
      }
    }
    return route;
  };
  return waterways.filter(waterway => waterway.protected && waterway.kind === 'strait').map(waterway => {
    // A simplified sea segment can span a narrow corridor without a node inside it.
    const trace = seaTrace(nearestSeaEdge(waterway.points[0]), nearestSeaEdge(waterway.points.at(-1)));
    const naturalDistance = waterway.points.slice(1).reduce((sum, p, i) => sum + gap(p, waterway.points[i]), 0);
    const corridorGap = Math.max(...waterway.points.map(point =>
      Math.min(...trace.slice(1).map((p, i) => gap(point, closestPoint(point, p, trace[i]))))));
    const routeLength = trace.slice(1).reduce((sum, p, i) => sum + gap(p, trace[i]), 0);
    const maxGap = Math.max(11, naturalDistance * 0.26);
    return { id: waterway.id, naturalDistance, routeLength: trace.length > 1 ? routeLength : null,
      corridorGap: Number.isFinite(corridorGap) ? corridorGap : null,
      verified: routeLength > 0 && corridorGap <= maxGap };
  });
}

function seam(packageData) {
  const { world } = packageData;
  if (!worldCampaign || world.wrapX === false) return null;
  const { graph } = new GameRuntime(world).session;
  const seamEdges = adjacency => adjacency.reduce((count, neighbors, from) => count + neighbors
    .filter(to => to > from && Math.abs(graph.nodeX[from] - graph.nodeX[to]) > world.width / 2).length, 0);
  let landRows = 0;
  for (let z = 2.5; z < world.height; z += 5) {
    landRows += Number(world.provinceAt(0.1, z) >= 0 && world.provinceAt(world.width - 0.1, z) >= 0);
  }
  return { land: seamEdges(graph.adjacency), sea: seamEdges(graph.seaAdjacency), landRows,
    wrappedAnchors: world.provinces.filter(province => {
      const [x, z] = province.center;
      return world.provinceAt(x - world.width, z) === province.id && world.provinceAt(x + world.width, z) === province.id;
    }).length };
}

function pacificOrder(packageData) {
  const { world } = packageData;
  if (!world.wrapX) return null;
  const runtime = new GameRuntime(world);
  const japan = world.countries.find(country => country.name === 'Japan');
  const hawaii = world.countries.find(country => country.name === 'Hawaii');
  const target = world.provinces.find(province => province.id === hawaii?.capitalProvinceId);
  assert.ok(japan && target && runtime.join('review-pacific-seam', japan.id).ok);
  const army = Object.values(runtime.session.state.armies).find(stack => stack.ownerCountryId === japan.id);
  assert.ok(army);
  const command = { type: 'moveArmy', armyId: army.id, x: target.center[0], z: target.center[1] };
  const plan = runtime.command(japan.id, command);
  const required = plan.requiredWarCountryIds ?? [];
  const result = required.length ? runtime.command(japan.id, { ...command, confirmedWarCountryIds: required }) : plan;
  const graph = runtime.session.graph;
  const route = [army.graphNodeId, ...(army.order?.path ?? [])];
  const seamLegs = route.slice(1).filter((node, i) => isSeaEdge(graph, route[i], node)
    && Math.abs(graph.nodeX[route[i]] - graph.nodeX[node]) > world.width / 2).length;
  const estimatedHours = result.ok ? remainingOrderTravelHours(runtime.session, army) : null;
  const states = new Set([army.status]);
  let elapsedHours = 0;
  let crossing = null;
  const step = .25;
  const maxHours = Math.max(240, (estimatedHours ?? 0) * 2);
  while (elapsedHours < maxHours && army.order && !crossing) {
    const before = { x: army.x, z: army.z, status: army.status };
    runtime.session.tick(step, { planAi: false });
    elapsedHours += step;
    states.add(army.status);
    if (before.status !== 'atSea' || army.status !== 'atSea' || Math.abs(army.x - before.x) <= world.width / 2) continue;
    const after = { x: army.x, z: army.z, status: army.status };
    const wrappedDelta = (dx) => dx - Math.round(dx / world.width) * world.width;
    const distance = Math.hypot(wrappedDelta(after.x - before.x), after.z - before.z);
    runtime.session.tick(step, { planAi: false });
    crossing = { elapsedHours, before, after, distance,
      bothInWater: world.provinceAt(before.x, before.z) < 0 && world.provinceAt(after.x, after.z) < 0,
      continuedInSameDirection: wrappedDelta(army.x - after.x) * wrappedDelta(after.x - before.x) > 0 };
  }
  return { from: japan.name, target: target.name, accepted: result.ok, routeNodes: route.length - 1, seamLegs,
    estimatedHours, states: [...states], crossing };
}

const [compiled, legacy, referenceManifest] = await Promise.all([
  loadWorld(candidate), loadWorld(baseline), readFile(join(baseline, 'world.json'), 'utf8').then(JSON.parse),
]);
const routes = JSON.parse(await readFile(join(candidate, 'authored-routes.json'), 'utf8'));
const rawUrban = new Set(referenceManifest.provinces.filter(p => p.terrain === 'Urban').map(p => p.id));
const checkedCandidate = inspect(compiled);
const landingCountry = worldCampaign ? 'Japan' : 'United Kingdom';
const result = { candidate: checkedCandidate, reference: inspect(legacy), offshoreLanding: landing(compiled, landingCountry),
  landingCountry, expansion: expansion(compiled, checkedCandidate.powers),
  roster: roster(compiled.world), referenceRoster: roster(legacy.world, rawUrban), referenceRuntimeRoster: roster(legacy.world),
  territories: territoryComparison(compiled.world, legacy.world), waterwayTransit: waterwayTransit(compiled, routes.waterways),
  seam: seam(compiled), referenceSeam: seam(legacy), pacificOrder: pacificOrder(compiled) };
if (!worldCampaign) result.britishLanding = result.offshoreLanding;
await mkdir(outputDirectory, { recursive: true });
await writeFile(join(outputDirectory, 'ironfronts-campaign-audit.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ counts: [result.candidate.provinces, result.candidate.countries, result.candidate.majorPowers, result.candidate.urban],
  candidateTravel: result.candidate.nearestForeignCityDistance, referenceTravel: result.reference.nearestForeignCityDistance,
  landing: result.offshoreLanding, badSpawns: result.candidate.badSpawns, upkeepFailures: result.candidate.deficient,
  expansionPasses: result.expansion.filter(power => power.routeNodes > 0).length, seam: result.seam,
  pacificCrossing: result.pacificOrder?.crossing }));
assert.deepEqual([result.candidate.provinces, result.candidate.countries, result.candidate.majorPowers, result.candidate.urban],
  worldCampaign ? [3303, 200, 102, 595] : [634, 53, 22, 140]);
assert.deepEqual(result.roster, result.referenceRoster, 'Every original faction requires its declared province and city counts');
const requiredStraits = ['bosphorus', 'dardanelles', ...(worldCampaign ? ['bering', 'malacca', 'messina-strait'] : [])];
for (const name of requiredStraits) {
  assert.ok(result.waterwayTransit.some(waterway => waterway.id === name && waterway.verified),
    'No compiled sea route follows the required strait ' + name);
}
if (worldCampaign) {
  assert.ok(result.seam.landRows > 0 && result.seam.sea > 0, 'World needs wrapped land coverage and sea routes');
  assert.equal(result.seam.wrappedAnchors, result.candidate.provinces);
  assert.ok(result.pacificOrder.accepted && result.pacificOrder.seamLegs > 0, 'The Japan to Hawaii order needs to cross the sea seam');
  const crossing = result.pacificOrder.crossing;
  assert.ok(crossing?.bothInWater && crossing.continuedInSameDirection && crossing.distance > 0 && crossing.distance < 50,
    'The army must sail across the map cut, stay in water, and continue without a position jump');
}
assert.equal(result.candidate.anchorFailures, 0);
assert.equal(result.candidate.badSpawns, 0);
assert.equal(result.candidate.industryFailures, 0);
assert.equal(result.candidate.movementConnectivity.provincesReachableByLandOrSea, result.candidate.provinces);
assert.deepEqual(result.candidate.deficient, []);
assert.ok(result.candidate.powers.every(power => power.openingArmies === 4 && power.nearestForeignCityDistance !== null));
assert.ok(result.expansion.every(power => power.routeNodes > 0), 'Some major powers cannot issue an opening expansion order');
assert.equal(result.offshoreLanding.status, 'arrived');
