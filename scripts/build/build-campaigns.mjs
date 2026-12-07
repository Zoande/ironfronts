import path from 'node:path';
import { exportsDirectory, lock, root, run, verifyMaterial } from './campaign-material.mjs';

const compiler = path.join(root, 'scripts', 'build', 'build-world.mjs');
const [, , selection = 'both', mode] = process.argv;
if (!['world', 'europe', 'both'].includes(selection)) throw new Error('Choose world, europe, or both.');
const theaters = selection === 'both' ? ['world', 'europe'] : [selection];
const legacy = mode === '--legacy' || process.env.IRONFRONTS_MAPS === 'legacy';

for (const theater of theaters) {
  const env = { ...process.env, MAP_KIND: theater };
  delete env.MAPMAKER_MATERIAL;
  delete env.MAPMAKER_INSTALL_CAMPAIGN;
  if (!legacy) {
    const campaign = lock[theater];
    const material = path.resolve(process.env.MAPMAKER_EXPORTS || exportsDirectory, campaign.mapId);
    verifyMaterial(material, campaign);
    env.MAPMAKER_MATERIAL = material;
    env.MAPMAKER_INSTALL_CAMPAIGN = '1';
  }
  run(process.execPath, [compiler], root, env);
}
