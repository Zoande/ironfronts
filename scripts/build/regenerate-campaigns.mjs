import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { MAPMAKER_FILES, readGeneratedMapConfig, readGeneratedMaterial } from '../world/mapmaker-source.mjs';
import { exportsDirectory, lock, root, run, verifyMaterial } from './campaign-material.mjs';

const work = path.join(root, '.mapmaker');
mkdirSync(work, { recursive: true });

function generator() {
  const stage = mkdtempSync(path.join(work, 'generator-stage-'));
  try {
    run('git', ['init', '--quiet'], stage);
    run('git', ['fetch', '--depth=1', 'https://github.com/Zoande/mapmaker.git', lock.mapmakerRevision], stage);
    run('git', ['checkout', '--quiet', '--detach', lock.mapmakerRevision], stage);
    const npm = process.env.npm_execpath;
    if (!npm) throw new Error('Build campaigns through npm so the pinned generator uses the same package manager.');
    run(process.execPath, [npm, 'ci', '--no-audit', '--no-fund'], stage);
    run(process.execPath, [npm, 'run', 'build'], stage);
    return stage;
  } catch (error) {
    rmSync(stage, { recursive: true, force: true });
    throw error;
  }
}

async function regenerate(directory, stage, campaign) {
  const cli = path.join(directory, 'dist', 'apps', 'cli', 'main.js');
  const preset = (suffix) => path.join(directory, 'presets', `${campaign.preset}-${suffix}.json`);
  const earthCache = path.resolve(process.env.MAPMAKER_EARTH_CACHE ?? path.join(work, 'earth-cache'));
  const earth = path.join(stage, 'earth');
  const scenario = path.join(stage, 'scenario');
  const exported = path.join(stage, 'material');
  const sourceEnv = { ...process.env, NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? '1' };
  const mapmaker = (...args) => run(process.execPath, [cli, ...args], directory, sourceEnv);
  mapmaker('prepare-earth', '--config', preset('earth'), '--cache', earthCache, '--out', earth);
  mapmaker('generate', '--geography', path.join(earth, 'geography.json'), '--policy', preset('islands'),
    '--preset', preset('scenario'), '--seed', String(lock.seed), '--out', scenario);
  mapmaker('validate', scenario, '--strict');
  mapmaker('export', scenario, '--format', 'ironfronts', '--surface-width', String(lock.surfaceWidth),
    '--resource-profile', preset('ironfronts-resources'), '--out', exported);
  verifyMaterial(exported, campaign);
  await readGeneratedMaterial(readGeneratedMapConfig(exported));
  const destination = path.join(exportsDirectory, campaign.mapId);
  for (const name of [...MAPMAKER_FILES, 'mapmaker-manifest.json']) {
    const bytes = readFileSync(path.join(exported, name));
    const manifest = name === 'mapmaker-manifest.json';
    const file = path.join(destination, manifest ? name : name + '.gz');
    mkdirSync(path.dirname(file), { recursive: true });
    const temporary = path.join(stage, 'output');
    writeFileSync(temporary, manifest ? bytes : gzipSync(bytes, { level: 9 }));
    renameSync(temporary, file);
  }
}

const directory = generator();
try {
  for (const campaign of [lock.world, lock.europe]) {
    const stage = mkdtempSync(path.join(work, 'export-stage-'));
    try {
      await regenerate(directory, stage, campaign);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
