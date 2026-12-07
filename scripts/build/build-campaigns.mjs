import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const work = path.join(root, '.mapmaker');
const lock = JSON.parse(readFileSync(path.join(root, 'campaign-maps.json'), 'utf8'));
const compiler = path.join(root, 'scripts', 'build', 'build-world.mjs');
const [, , selection = 'both', mode] = process.argv;
if (!['world', 'europe', 'both'].includes(selection)) throw new Error('Choose world, europe, or both.');
const theaters = selection === 'both' ? ['world', 'europe'] : [selection];
const legacy = mode === '--legacy' || process.env.IRONFRONTS_MAPS === 'legacy';

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed (${result.signal ?? result.status}).`);
}

function publishDirectory(stage, destination) {
  try { renameSync(stage, destination); }
  catch (error) {
    if (!existsSync(destination) || !['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error;
  }
}

function generator() {
  const directory = path.join(work, `generator-${lock.mapmakerRevision}`);
  if (existsSync(directory)) return directory;
  const stage = mkdtempSync(path.join(work, 'generator-stage-'));
  try {
    run('git', ['init', '--quiet'], stage);
    run('git', ['fetch', '--depth=1', 'https://github.com/Zoande/mapmaker.git', lock.mapmakerRevision], stage);
    run('git', ['checkout', '--quiet', '--detach', lock.mapmakerRevision], stage);
    const npm = process.env.npm_execpath;
    if (!npm) throw new Error('Build campaigns through npm so the pinned generator uses the same package manager.');
    run(process.execPath, [npm, 'ci', '--no-audit', '--no-fund'], stage);
    run(process.execPath, [npm, 'run', 'build'], stage);
    publishDirectory(stage, directory);
    return directory;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

function verifyMaterial(directory, campaign) {
  const bytes = readFileSync(path.join(directory, 'mapmaker-manifest.json'));
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== campaign.manifestSha256 || JSON.parse(bytes.toString('utf8')).mapId !== campaign.mapId) {
    throw new Error(`Mapmaker export does not match the reviewed material for ${campaign.preset}.`);
  }
}

function materialFor(campaign) {
  const cache = path.join(work, 'material');
  const material = process.env.MAPMAKER_EXPORTS
    ? path.resolve(process.env.MAPMAKER_EXPORTS, campaign.mapId)
    : path.join(cache, campaign.mapId);
  if (!existsSync(material) && !process.env.MAPMAKER_EXPORTS) {
    mkdirSync(cache, { recursive: true });
    const stage = mkdtempSync(path.join(cache, 'stage-'));
    try {
      const directory = generator();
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
      publishDirectory(exported, material);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
  verifyMaterial(material, campaign);
  return material;
}

if (!legacy) mkdirSync(work, { recursive: true });
for (const theater of theaters) {
  const env = { ...process.env, MAP_KIND: theater };
  delete env.MAPMAKER_MATERIAL;
  delete env.MAPMAKER_INSTALL_CAMPAIGN;
  if (!legacy) {
    env.MAPMAKER_MATERIAL = materialFor(lock[theater]);
    env.MAPMAKER_INSTALL_CAMPAIGN = '1';
  }
  run(process.execPath, [compiler], root, env);
}
