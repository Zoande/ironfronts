/** Reproducible server publication benchmark against the generated Europe map.
 * Run: npm run build:europe && node --import tsx tests/performance/projection-benchmark.mjs
 * Optional --cpu-prof before --import to inspect the production projection path.
 * No production snapshots or account data are required. */
import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
process.env.MAP_KIND = 'europe';
process.env.IRONFRONTS_DEBUG_CONTROLS_ENABLED = 'true';
process.env.IRONFRONTS_DEV_SIM_SPEED = '100';
const { loadWorld } = await import('../../apps/game-server/src/world-loader.ts');
const { GameRuntime } = await import('../../apps/game-server/src/runtime.ts');
const { ProjectionPublisher } = await import('../../apps/game-server/src/publisher.ts');
const { world } = await loadWorld(process.env.IRONFRONTS_PROJECTION_WORLD ?? 'public/europe');
const iterations = Number(process.env.IRONFRONTS_PROJECTION_ITERATIONS ?? 40);
const counts = (process.env.IRONFRONTS_PROJECTION_CLIENTS ?? '0,1,2,4,8,16').split(',').map(Number);
const activity = process.env.IRONFRONTS_PROJECTION_ACTIVITY ?? 'idle';
if (!Number.isInteger(iterations) || iterations < 1 || !['idle', 'moving'].includes(activity)) {
  throw new Error('Use a positive iteration count and idle or moving activity.');
}
// Freeze only the synthetic wall clock; performance.now still measures CPU.
const epoch = Date.UTC(2026, 0, 1);
let now = epoch;
Date.now = () => now;
const initial = new GameRuntime(world);
const eligible = initial.session.diagnostics.eligibleCountryIds;
if (counts.some(count => !Number.isInteger(count) || count < 0 || count > eligible.length)) {
  throw new Error('Client counts must fit the generated campaign.');
}
const preferred = [6, 42, 2, 9, 7].filter(id => eligible.includes(id));
const viewers = [...new Set([...preferred, ...eligible])].slice(0, Math.max(...counts));
for (const countryId of viewers) initial.join(`benchmark-${countryId}`, countryId);
function assignMovement(runtime) {
  let assignedTotal = 0;
  for (const countryId of viewers) {
    let assigned = 0;
    for (const army of Object.values(runtime.session.state.armies)) {
      if (assigned >= 8) break;
      if (army.ownerCountryId !== countryId || army.air || army.order) continue;
      for (const node of runtime.session.graph.adjacency[army.graphNodeId]) {
        const x = runtime.session.graph.nodeX[node], z = runtime.session.graph.nodeZ[node];
        if (runtime.session.state.provinceOwners[world.provinceAt(x, z)] !== countryId) continue;
        if (runtime.command(countryId, { type: 'moveArmy', armyId: army.id, x, z }).ok) {
          assigned++; assignedTotal++; break;
        }
      }
    }
  }
  return assignedTotal;
}
const movingArmies = activity === 'moving' ? assignMovement(initial) : 0;
const snapshot = initial.snapshot();
if (process.env.IRONFRONTS_PROJECTION_SNAPSHOT) await writeFile(process.env.IRONFRONTS_PROJECTION_SNAPSHOT, JSON.stringify(snapshot));
const report = { provinces: world.provinces.length, countries: Object.keys(snapshot.state.countries).length,
  armies: Object.keys(snapshot.state.armies).length, iterations, activity, movingArmies, viewers, samples: [],
  note: 'Generated campaign, synthetic clients and optional live movement; CPU wall times, not replayed production load.' };
for (const count of counts) {
  now = epoch;
  // Start active orders through the public command path in both revisions.
  // Save/restore is tested separately and is not part of publication timing.
  const runtime = activity === 'moving' ? new GameRuntime(world) : new GameRuntime(world, structuredClone(snapshot));
  if (activity === 'moving') {
    for (const countryId of viewers) runtime.join(`benchmark-${countryId}`, countryId);
    assignMovement(runtime);
  }
  const connections = viewers.slice(0, count).map(countryId => ({ accountId: `benchmark-${countryId}`,
    countryId, revision: 0, projection: runtime.projection(countryId), socket: {} }));
  let bytes = 0;
  const publisher = new ProjectionPublisher(runtime, () => connections, (_connection, message) => {
    bytes += Buffer.byteLength(JSON.stringify(message));
    return true;
  }, () => 100);
  const samples = [], sizes = [];
  for (let iteration = -10; iteration < iterations; iteration++) {
    now += 250;
    if (activity === 'moving') runtime.session.tick(0.25 * 100 / 3_600, {
      planAi: false, wallTimeMs: now, movementWallInterval: { startEpochMs: now - 250, endEpochMs: now },
    });
    else {
      runtime.session.state.simulationTick++;
      runtime.session.state.clock.gameTimeHours += 0.25 * 100 / 3_600;
    }
    bytes = 0;
    const started = performance.now();
    publisher.publish();
    const elapsed = performance.now() - started;
    if (iteration >= 0) { samples.push(elapsed); sizes.push(bytes); }
  }
  samples.sort((a, b) => a - b);
  const row = { clients: count, medianMs: samples[Math.floor(samples.length / 2)],
    p95Ms: samples[Math.min(samples.length - 1, Math.floor(samples.length * .95))],
    averageMs: samples.reduce((sum, ms) => sum + ms, 0) / samples.length,
    averageBytesPerPublication: sizes.reduce((sum, size) => sum + size, 0) / sizes.length };
  report.samples.push(row);
  console.log(JSON.stringify(row));
}
await mkdir('artifacts', { recursive: true });
await writeFile(process.env.IRONFRONTS_PROJECTION_REPORT ?? 'artifacts/projection-benchmark.json', JSON.stringify(report, null, 2));
