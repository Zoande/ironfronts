/**
 * Synthetic, repeatable 3,303-province WebSocket replica-update CPU benchmark.
 * Compares the former deep clone with the production incremental-copy code.
 * Does not use real accounts or assert a hardware-specific speed target.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { applyDelta } from '../../src/client/replica-store.ts';

const COLLECTIONS = [
  'countries', 'provinceOwners', 'provinceBuildings', 'provinceActions',
  'productionQueues', 'constructionQueues', 'provinceEconomies', 'rallyPoints',
  'armies', 'relations',
];

function previousDeepClone(state, delta) {
  const next = structuredClone(state);
  Object.assign(next, delta.changed);
  for (const key of COLLECTIONS) {
    const target = next[key] ??= {};
    Object.assign(target, delta.upserts[key] ?? {});
    for (const id of delta.removals[key] ?? []) delete target[id];
  }
  return next;
}

const state = {
  viewerCountryId: 1, simulationTick: 10,
  ownCountry: { id: 1, name: 'Benchmark', stockpile: { funds: 1000, manpower: 1000 } },
  countries: {}, provinceOwners: {}, provinceBuildings: {}, provinceActions: {},
  productionQueues: {}, constructionQueues: {}, provinceEconomies: {},
  rallyPoints: {}, armies: {}, relations: {},
};
for (let i = 0; i < 200; i++) {
  state.countries[i] = { id: i, name: 'Country ' + i, alive: true, controller: 'ai' };
}
for (let i = 0; i < 3_303; i++) {
  state.provinceOwners[i] = i % 200;
  state.provinceBuildings[i] = { industry: i % 5, barracks: i % 2, airfield: i % 3 };
  state.provinceEconomies[i] = {
    production: { funds: 3 + i % 7, metal: i % 11, oil: i % 5 },
    deposits: { metal: 20 + i % 120, oil: i % 27 },
    workers: 100 + i % 300, morale: 0.75 + (i % 20) / 100,
  };
}
for (let i = 0; i < 200; i++) {
  state.armies[i] = {
    id: 'army-' + i, x: i * 1.2, z: i * 2.4,
    composition: { groups: Array.from({ length: 5 }, (_, j) => ({ typeId: 'type-' + j, count: 10, health: 1 })) },
    route: Array.from({ length: 9 }, (_, j) => ({ x: i + j * 2, z: i + j * 3 })),
  };
}
const delta = {
  changed: { simulationTick: 11 },
  upserts: { armies: { 3: { ...state.armies[3], x: 12.5 } } },
  removals: {}, redactions: [],
};

const iterations = Number(process.env.IRONFRONTS_REPLICA_ITERATIONS ?? 120);
function measure(name, fn) {
  for (let i = 0; i < 10; i++) fn(state, delta);
  const samples = [];
  for (let i = 0; i < iterations; i++) {
    const started = performance.now();
    const next = fn(state, delta);
    samples.push(performance.now() - started);
    if (next.armies[3].x !== 12.5 || state.armies[3].x === 12.5) throw Error('Replica state corrupted');
  }
  samples.sort((a, b) => a - b);
  return {
    name, runs: samples.length,
    medianMs: samples[Math.floor(samples.length / 2)],
    p95Ms: samples[Math.floor(samples.length * 0.95)],
    averageMs: samples.reduce((sum, ms) => sum + ms, 0) / samples.length,
  };
}
const baseline = measure('previous deep clone', previousDeepClone);
const optimized = measure('incremental structural sharing', applyDelta);
const report = {
  provinces: 3_303, countries: 200, armies: 200, iterations,
  baseline, optimized,
  medianSpeedup: baseline.medianMs / Math.max(optimized.medianMs, Number.EPSILON),
  note: 'CPU wall times on this CI machine; not a laptop battery or FPS measurement.',
};
await mkdir('artifacts', { recursive: true });
await writeFile('artifacts/replica-delta-benchmark.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
