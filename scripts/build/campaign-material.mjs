import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../..', import.meta.url));
export const lock = JSON.parse(readFileSync(path.join(root, 'campaign-maps.json'), 'utf8'));
export const exportsDirectory = path.join(root, 'material', 'campaigns');

export function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed (${result.signal ?? result.status}).`);
}

export function verifyMaterial(directory, campaign) {
  const bytes = readFileSync(path.join(directory, 'mapmaker-manifest.json'));
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== campaign.manifestSha256 || JSON.parse(bytes.toString('utf8')).mapId !== campaign.mapId) {
    throw new Error(`Mapmaker export does not match the reviewed material for ${campaign.preset}.`);
  }
}
