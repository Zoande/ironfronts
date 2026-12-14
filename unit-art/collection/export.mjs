import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { collection } from './catalog.ts';
import { carve } from './workshop.ts';
import { glb } from './gltf.ts';
import { paintAtlas } from './atlas.mjs';

const args = process.argv.slice(2);
const editable = args.includes('--editable');
const output = process.env.IRONFRONTS_MODELS ?? (editable ? 'artifacts/editable' : 'public/models/campaign');
const names = args.filter(value => !value.startsWith('--'));
const chosen = collection.filter(d => (!names.length || names.includes(d.family) || names.includes(d.id))
  && !(args.includes('--deployed') && d.packed) && !(args.includes('--packed') && !d.packed));
if (!chosen.length || names.some(name => !chosen.some(d => d.family === name || d.id === name))) {
  throw Error('Unknown campaign design filter ' + names.join(', '));
}
mkdirSync(output, { recursive: true });
paintAtlas(output);
if (!editable && !process.env.IRONFRONTS_MODELS && chosen.length === collection.length) {
  await import('./axles.mjs');
}
let total = 0;
for (const design of chosen) {
  const models = [0, 1, 2].map(lod => carve(design, lod));
  const body = glb(design, models);
  const encoded = editable ? body : gzipSync(body, { level: 9 });
  const file = design.id + (editable ? '.glb' : '.glb.gz');
  writeFileSync(join(output, file), encoded);
  total += encoded.length;
  console.log(file, models.map(m => m.indices.length / 3).join(' / '), 'triangles,', encoded.length, 'bytes');
}
console.log(chosen.length, 'campaign designs,', (total / 1048576).toFixed(2), 'MiB');
