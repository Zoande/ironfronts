import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

export const MAPMAKER_FILES = [
  'geometry/province_polygons_decoded.json', 'geometry/terrain_marker_positions.json',
  'metadata/provinces.json', 'metadata/map_metadata.json', 'metadata/countries.json', 'metadata/initial_ownership.json',
  'topology/province_adjacency.json', 'topology/logical_border_segments.json',
  'movement/connection_segments.json', 'movement/network_nodes.json',
  'movement/authored-routes.json', 'metadata/resource-potential.json',
];

const isSha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const boundedNumber = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export function readGeneratedMapConfig(directory) {
  if (!directory) return null;
  const root = realpathSync(directory);
  const manifest = JSON.parse(readFileSync(path.join(root, 'mapmaker-manifest.json'), 'utf8'));
  const dimensions = ['width', 'height'].every(key => boundedNumber(manifest[key], 20, 50_000));
  const field = Number.isInteger(manifest.fieldWidth) && boundedNumber(manifest.fieldWidth, 256, 2048);
  const depth = Math.round(manifest.idWidth * manifest.height / manifest.width);
  if (manifest.version !== 1 || typeof manifest.mapId !== 'string'
      || !/^mapmaker-[a-z][a-z0-9-]{0,80}-[a-f0-9]{12}$/.test(manifest.mapId)
      || !isSha(manifest.sourceHash) || !manifest.mapId.endsWith(manifest.sourceHash.slice(0, 12))
      || typeof manifest.wrapX !== 'boolean' || !dimensions || !field || manifest.idWidth !== manifest.fieldWidth * 2
      || depth < 8 || manifest.idWidth * depth > 16_000_000
      || !Number.isInteger(manifest.seed) || !boundedNumber(manifest.seed, 0, 0xffffffff)
      || !Number.isInteger(manifest.provinceCount) || !boundedNumber(manifest.provinceCount, 1, 4096)
      || !manifest.files || Object.keys(manifest.files).length !== MAPMAKER_FILES.length
      || !MAPMAKER_FILES.every(name => Object.hasOwn(manifest.files, name) && isSha(manifest.files[name]))) {
    throw new Error('Unsupported or invalid Mapmaker package manifest');
  }
  return { root, manifest };
}

export async function readGeneratedMaterial(config) {
  return new Map(await Promise.all(MAPMAKER_FILES.map(async name => {
    const source = path.join(config.root, name);
    let compressed = false;
    const file = await realpath(source).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      compressed = true;
      return realpath(source + '.gz');
    });
    if (!file.startsWith(config.root + path.sep)) throw new Error('Mapmaker input resolves outside its package: ' + name);
    const stored = await readFile(file);
    const bytes = compressed ? gunzipSync(stored) : stored;
    if (createHash('sha256').update(bytes).digest('hex') !== config.manifest.files[name]) {
      throw new Error('Mapmaker material checksum mismatch: ' + name);
    }
    return [name, JSON.parse(bytes.toString('utf8'))];
  })));
}
