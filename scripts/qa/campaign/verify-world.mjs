/**
 * Compare against public/ in a clean build of the pre-art revision. All
 * files the campaign can read, including the manifest, must be identical.
 * node scripts/qa/campaign/verify-world.mjs /path/to/old/public [world|europe]
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const [reference, campaign] = process.argv.slice(2);
if (!reference) throw new Error('Supply a reference public/ directory.');
if (campaign) assert(['world', 'europe'].includes(campaign));
const hash = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
// Build duration is the only nondeterministic part of the diagnostic report.
// Compare every other key, including the complete route and water audits.
async function audit(path) {
  const data = await json(path);
  delete data.waterways.buildMilliseconds;
  delete data.waterways.visualSurface.totalBuildMilliseconds;
  delete data.visualRivers.buildMilliseconds;
  return data;
}
async function flatFiles(dir) {
  return (await readdir(dir, { withFileTypes: true })).filter(file => file.isFile()).map(file => file.name).sort();
}
for (const map of campaign ? [campaign] : ['world', 'europe']) {
  const root = join('public', map);
  const old = join(reference, map);
  const files = await flatFiles(root);
  assert.deepEqual(files, await flatFiles(old), map + ' root file list');
  const digest = createHash('sha256');
  for (const file of files) {
    if (file === 'world-generation-report.json') {
      assert.deepEqual(await audit(join(root, file)), await audit(join(old, file)));
      continue;
    }
    const current = await hash(join(root, file));
    assert.equal(current, await hash(join(old, file)), map + '/' + file);
    digest.update(file).update(current);
  }
  const master = await json(join(root, 'world.json'));
  const network = await json(join(root, 'road-network.json'));
  const scene = await json(join(root, 'hydrology', 'world.json'));
  const report = await json(join(root, 'hydrology', 'world-generation-report.json'));
  assert.deepEqual(master.world, scene.world);
  assert.deepEqual(master.provinces, scene.provinces);
  assert.deepEqual(master.source, scene.source);
  assert.equal(scene.counts.hiddenRoads, network.edges.filter(e => e.dotted).length);
  assert.equal(scene.counts.emittedRoads, network.edges.filter(e => !e.dotted).length);
  assert.equal(master.counts.roadCenterlinePoints, scene.counts.roadCenterlinePoints);
  assert.equal(scene.counts.bridges, report.roads.bridges.length);
  assert.deepEqual(scene.terrain.bridgeSpans, report.roads.bridges.map(({edge, from, to, gaps}) => ({edge, from, to, ...(gaps && {gaps})})));
  for (const span of report.roads.bridges) {
    const edge = network.edges[span.edge];
    assert(edge && !edge.dotted && span.from >= 0 && span.to < edge.pointCount && span.from < span.to);
  }
  console.log(map, files.length - 1, 'files byte-identical plus matching audit excluding timers, SHA-256', digest.digest('hex'));
  console.log(scene.counts.provinces, 'provinces,', network.nodes.length, 'nodes,', network.edges.length,
    'unchanged routes,', scene.counts.bridges, 'bridge spans.');
}
