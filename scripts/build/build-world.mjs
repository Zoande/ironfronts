import { access, copyFile, cp, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInfrastructure } from './build-infrastructure.mjs';
import { auditLandConnections } from '../infrastructure/segment-audit.mjs';
import { FIELD_HEIGHT, FIELD_WIDTH, ID_HEIGHT, ID_WIDTH, SEED, WORLD_HEIGHT, WORLD_WIDTH } from '../world/config.mjs';
import { blurField, clamp, distanceToValue } from '../world/raster.mjs';
import { writeTypedArtifact } from '../world/artifact-writer.mjs';
import { buildBorders, buildConnections, chunkInstanceRecords, chunkLineRecords } from '../world/chunk-packing.mjs';
import { buildInstances } from '../world/instances.mjs';
import { districts } from '../world/districts.mjs';
import { FLORA, TOWN_MESHES } from '../../unit-art/scene/catalog.ts';
import { SITE_STRIDE } from '../../unit-art/scene/plots.ts';
import { generateTopography } from '../world/topography.mjs';
import { buildBankField, findShorelineChunks } from '../world/water-fields.mjs';
import { buildWaterways } from '../world/waterways.mjs';
import { buildTerrainAwareWaterways } from '../world/terrain-aware-waterways.mjs';
import { fbm } from '../world/noise.mjs';
import { buildVisualRiverField } from '../world/visual-rivers.mjs';
import { alignBordersToRivers } from '../world/border-river-alignment.mjs';
import { carveProfileBeds, carveRiverTerrain, buildTerrainTopology, promoteRiverChannelsToTerrain } from '../world/river-overlay-terrain.mjs';
import { solveRiverProfiles } from '../world/river-profiles.mjs';
import { sculptLandscape, shelfDistance } from '../world/landscape.mjs';
import { buildCampaignRoads } from '../world/campaign-roads.mjs';
import { buildBakedTerrainAlbedo, buildSceneAlbedo, buildNavigationField, buildTerrainNormals } from '../world/terrain-precompute.mjs';
import { fillProvincePolygon, readMaterialJson } from '../world/source-data.mjs';
import { buildPoliticalPalette } from '../world/political-palette.mjs';
import { generateCampaignMap } from './generate-campaign-map.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const EUROPE = process.env.MAP_KIND === 'europe';
const MATERIAL = path.join(ROOT, 'material', ...(EUROPE ? ['europe'] : []));
const PUBLIC = path.join(ROOT, 'public');
const PACKAGE_NAME = EUROPE ? 'europe' : 'world';
const FINAL_OUTPUT = path.join(PUBLIC, PACKAGE_NAME);
const OUTPUT = path.join(PUBLIC, `.${PACKAGE_NAME}-staging-${process.pid}`);
const BACKUP_OUTPUT = path.join(PUBLIC, `.${PACKAGE_NAME}-previous`);
const TEXTURES = path.join(ROOT, 'public', 'textures');
const HYDROLOGY_ONLY = process.argv.includes('--water-presentation');

function assertManagedOutput(target) {
  const relative = path.relative(PUBLIC, path.resolve(target));
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Refusing to manage unexpected world output path: ${target}`);
  }
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

function isDirectoryLock(error) {
  return process.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
}

async function renameWorldDirectory(from, to) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (!isDirectoryLock(error) || attempt >= 11) throw error;
      await delay(100 * (attempt + 1));
    }
  }
}

async function recoverInterruptedPromotion(finalDir, backupDir) {
  const [finalExists, backupExists] = await Promise.all([exists(finalDir), exists(backupDir)]);
  if (!finalExists && backupExists) {
    await renameWorldDirectory(backupDir, finalDir);
    console.warn('Recovered the previous world package after an interrupted promotion.');
  } else if (finalExists && backupExists) {
    await rm(backupDir, { recursive: true, force: true });
  }
}

async function validateStagedWorld() {
  for (const name of ['world.json', 'province-ids.u16', 'height.f32', 'surface.rgba8', 'road-network.json', 'road-centerlines.f32']) {
    const info = await stat(path.join(OUTPUT, name));
    if (!info.isFile() || info.size === 0) throw new Error(`Generated world asset is empty: ${name}`);
  }
  const manifest = JSON.parse(await readFile(path.join(OUTPUT, 'world.json'), 'utf8'));
  if (manifest.counts?.provinces !== (EUROPE ? 634 : 3_303)) throw new Error('Generated world manifest failed province-count validation');
}

async function promoteStagedDirectory(finalDir, backupDir) {
  const hadPreviousWorld = await exists(finalDir);
  if (hadPreviousWorld) await renameWorldDirectory(finalDir, backupDir);
  try {
    try {
      await renameWorldDirectory(OUTPUT, finalDir);
    } catch (error) {
      if (!isDirectoryLock(error) || await exists(finalDir)) throw error;
      // Some Windows file watchers keep nested directories open. Publish
      // their manifests last so the client sees only a complete package.
      try {
        await cp(OUTPUT, finalDir, { recursive: true, filter: (source) => path.basename(source) !== 'world.json' });
        for (const name of ['hydrology/world.json', 'world.json']) {
          if (await exists(path.join(OUTPUT, name))) await copyFile(path.join(OUTPUT, name), path.join(finalDir, name));
        }
      } catch (copyError) {
        await rm(finalDir, { recursive: true, force: true });
        throw copyError;
      }
      await rm(OUTPUT, { recursive: true, force: true }).catch((cleanupError) => {
        console.warn(`Published the staged package but could not remove ${OUTPUT}: ${cleanupError.message}`);
      });
    }
  } catch (error) {
    if (hadPreviousWorld && !await exists(finalDir) && await exists(backupDir)) {
      await renameWorldDirectory(backupDir, finalDir);
    }
    throw error;
  }
  await rm(backupDir, { recursive: true, force: true });
}

const terrainCodes = new Map([
  [10, 0],
  [11, 1],
  [12, 2],
  [13, 3],
  [14, 4],
]);

const visualCodes = new Map([
  ['', 0],
  ['Desert', 1],
  ['Mediterranean', 2],
  ['Boreal', 3],
  ['Jungle', 4],
  ['Grassland', 5],
  ['Tundra', 6],
  ['Sand Dunes', 7],
  ['Arctic', 8],
]);

async function compileMap(output, hydrology) {
  await mkdir(output, { recursive: true });
  const [geometry, metadata, markers, borderData, connectionData, networkData, mapMetadata,
    countryData, ownershipData, provinceAdjacencyData] = await Promise.all([
    readMaterialJson(MATERIAL, 'geometry/province_polygons_decoded.json'),
    readMaterialJson(MATERIAL, 'metadata/provinces.json'),
    readMaterialJson(MATERIAL, 'geometry/terrain_marker_positions.json'),
    readMaterialJson(MATERIAL, 'topology/logical_border_segments.json'),
    readMaterialJson(MATERIAL, 'movement/connection_segments.json'),
    readMaterialJson(MATERIAL, 'movement/network_nodes.json'),
    readMaterialJson(MATERIAL, 'metadata/map_metadata.json'),
    readMaterialJson(MATERIAL, 'metadata/countries.json'),
    readMaterialJson(MATERIAL, 'metadata/initial_ownership.json'),
    readMaterialJson(MATERIAL, 'topology/province_adjacency.json'),
  ]);

  if (geometry.provinces.length !== mapMetadata.province_count || metadata.provinces.length !== mapMetadata.province_count) {
    throw new Error('Province count differs from map metadata');
  }

  console.log(`Rasterizing ${geometry.provinces.length} provinces at ${ID_WIDTH}x${ID_HEIGHT}…`);
  const provinceIds = new Uint16Array(ID_WIDTH * ID_HEIGHT);
  const geometryById = new Map();
  for (const province of geometry.provinces) {
    geometryById.set(province.province_id, province);
    for (const component of province.components) fillProvincePolygon(provinceIds, component, province.province_id + 1);
  }
  const metadataById = new Map(metadata.provinces.map((province) => [province.province_id, province]));
  const maximumProvinceId = Math.max(...metadata.provinces.map((province) => province.province_id));
  const areaCounts = new Uint32Array(maximumProvinceId + 2);
  for (const encodedId of provinceIds) areaCounts[encodedId] += 1;
  const provinceOwners = new Uint32Array(maximumProvinceId + 2);
  for (const ownership of ownershipData.ownership) {
    provinceOwners[ownership.province_id + 1] = ownership.initial_owner_id;
  }
  const provinceLabelData = new Float32Array((maximumProvinceId + 2) * 3);
  for (const province of metadata.provinces) {
    const encodedId = province.province_id + 1;
    provinceLabelData[encodedId * 3] = province.center_x;
    provinceLabelData[encodedId * 3 + 1] = province.center_y;
    provinceLabelData[encodedId * 3 + 2] = areaCounts[encodedId];
  }
  const provinceAdjacency = new Uint32Array(provinceAdjacencyData.adjacencies.length * 2);
  for (let index = 0; index < provinceAdjacencyData.adjacencies.length; index += 1) {
    const adjacency = provinceAdjacencyData.adjacencies[index];
    provinceAdjacency[index * 2] = adjacency.province_a_id + 1;
    provinceAdjacency[index * 2 + 1] = adjacency.province_b_id + 1;
  }
  const politicalPalette = buildPoliticalPalette(countryData.countries, provinceOwners, provinceAdjacency, SEED);
  const countries = countryData.countries.map((country) => ({
    id: country.country_id,
    name: country.nation_name,
    ...politicalPalette.get(country.country_id),
    capitalProvinceId: country.capital_province_id,
  }));
  if (metadata.provinces.some((province) => provinceOwners[province.province_id + 1] === 0)) {
    throw new Error('Every province must have an initial country owner');
  }

  console.log(`Building ${FIELD_WIDTH}x${FIELD_HEIGHT} terrain fields…`);
  const surface = new Uint8Array(FIELD_WIDTH * FIELD_HEIGHT * 4);
  const landField = new Float32Array(FIELD_WIDTH * FIELD_HEIGHT);
  const reliefField = new Float32Array(FIELD_WIDTH * FIELD_HEIGHT);
  const terrainField = new Uint8Array(FIELD_WIDTH * FIELD_HEIGHT);
  const biomeField = new Uint8Array(FIELD_WIDTH * FIELD_HEIGHT);
  const provinceField = new Uint16Array(FIELD_WIDTH * FIELD_HEIGHT);

  for (let y = 0; y < FIELD_HEIGHT; y += 1) {
    const idY = Math.min(ID_HEIGHT - 1, Math.floor((y + 0.5) / FIELD_HEIGHT * ID_HEIGHT));
    for (let x = 0; x < FIELD_WIDTH; x += 1) {
      const idX = Math.min(ID_WIDTH - 1, Math.floor((x + 0.5) / FIELD_WIDTH * ID_WIDTH));
      const encodedId = provinceIds[idY * ID_WIDTH + idX];
      const index = y * FIELD_WIDTH + x;
      if (encodedId === 0) {
        terrainField[index] = 255;
        continue;
      }
      const province = metadataById.get(encodedId - 1);
      provinceField[index] = encodedId;
      const terrain = terrainCodes.get(province.terrain_type_id) ?? 0;
      const biome = visualCodes.get(province.visual_terrain_tag ?? '') ?? 0;
      terrainField[index] = terrain;
      biomeField[index] = biome;
      landField[index] = 1;
      reliefField[index] = [12, 46, 126, 30, 10][terrain];
    }
  }
  const provisionalCoastBlend = blurField(landField.slice(), FIELD_WIDTH, FIELD_HEIGHT, 5, 3);
  const provisionalLandDistance = distanceToValue(landField, FIELD_WIDTH, FIELD_HEIGHT, 0);
  let topography = generateTopography({
    landField, terrainField, provinceField, coastBlend: provisionalCoastBlend, landDistance: provisionalLandDistance,
    markers, borderData, connectionData, networkData, provinces: metadata.provinces,
  });
  let heights = topography.heights;
  let topographyReport = topography.report;

  console.log('Packing movement graph, forests, and cities…');
  const suppressedLandConnections = auditLandConnections(connectionData, {
    landField, fieldWidth: FIELD_WIDTH, fieldHeight: FIELD_HEIGHT,
    worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
  });
  console.log(`Legacy connection audit: ${suppressedLandConnections.size} land segments cross water; their canonical dotted roads remain traversable.`);
  const connections = buildConnections(connectionData, suppressedLandConnections);

  // The first pass supplies the exclusion mask used to distinguish authored
  // movement rivers from visual-only topology channels.
  console.log('Preparing river corridors...');
  const preliminaryWaterways = buildWaterways({
    networkData, connectionData, provinceIds, idWidth: ID_WIDTH, idHeight: ID_HEIGHT, heights,
    heightWidth: FIELD_WIDTH, heightHeight: FIELD_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
  });
  console.log('Expanding narrow visual-only river channels...');
  const visualRivers = buildVisualRiverField({
    provinceIds, movementMask: preliminaryWaterways.mask, networkData, connectionData, width: ID_WIDTH, height: ID_HEIGHT,
    worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT, wrapX: !hydrology || !EUROPE,
    shorelineTerrain: hydrology ? { heights, width: FIELD_WIDTH, height: FIELD_HEIGHT } : undefined,
  });
  console.log('Restoring river channels as intact overlay terrain...');
  const riverTerrain = promoteRiverChannelsToTerrain({
    landField, terrainField, biomeField, provinceField, reliefField,
    width: FIELD_WIDTH, height: FIELD_HEIGHT,
    movementMask: preliminaryWaterways.mask, visualMask: visualRivers.mask,
    maskWidth: ID_WIDTH, maskHeight: ID_HEIGHT,
  });
  const terrainLandField = riverTerrain.terrainLandField;
  const terrainCoastBlend = blurField(terrainLandField.slice(), FIELD_WIDTH, FIELD_HEIGHT, 5, 3);
  const terrainLandDistance = distanceToValue(terrainLandField, FIELD_WIDTH, FIELD_HEIGHT, 0);
  topography = generateTopography({
    landField: terrainLandField, terrainField, provinceField,
    coastBlend: terrainCoastBlend, landDistance: terrainLandDistance,
    markers, borderData, connectionData, networkData, provinces: metadata.provinces,
  });
  heights = topography.heights;
  topographyReport = topography.report;
  topographyReport.riverOverlayRestoration = {
    method: 'province-zero river channels promoted before final topography generation',
    restoredCells: riverTerrain.restoredCells,
  };
  const terrainTopology = buildTerrainTopology(provinceIds, preliminaryWaterways.mask, visualRivers.mask);
  const riverMask = new Uint8Array(provinceIds.length);
  for (let index = 0; index < riverMask.length; index += 1) {
    riverMask[index] = preliminaryWaterways.mask[index] > 127 || visualRivers.mask[index] > 127 ? 1 : 0;
  }
  const riverTerrainOptions = {
    heights, width: FIELD_WIDTH, height: FIELD_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
    maskWidth: ID_WIDTH, maskHeight: ID_HEIGHT,
  };
  let riverProfiles;
  if (hydrology) {
    console.log('Solving river elevations and carving river beds and banks...');
    riverProfiles = solveRiverProfiles({
      provinceIds, movementMask: preliminaryWaterways.mask, visualMask: visualRivers.mask,
      heights, heightWidth: FIELD_WIDTH, heightHeight: FIELD_HEIGHT, width: ID_WIDTH, height: ID_HEIGHT,
      worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT, wrapX: !EUROPE,
    });
    topographyReport.riverProfiles = riverProfiles.report;
    topographyReport.riverCarving = carveProfileBeds({
      ...riverTerrainOptions, profiles: riverProfiles, wrapX: !EUROPE, terrainTopology, riverMask,
    });
  } else {
    topographyReport.riverCarving = carveRiverTerrain({
      ...riverTerrainOptions, landField: terrainLandField,
      movementMask: preliminaryWaterways.mask, visualMask: visualRivers.mask,
    });
  }
  // Cosmetic only: nudges the *rendered* border line onto a river it already
  // runs close beside. Never touches provinceIds/heights/terrain, so it
  // cannot desync border ownership from anything gameplay actually reads.
  console.log('Aligning land border segments to nearby rivers...');
  const riverAlignedBorderData = alignBordersToRivers(borderData, riverMask, {
    idWidth: ID_WIDTH, idHeight: ID_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
  });
  console.log(`Border alignment: ${riverAlignedBorderData.report.snappedVertices} / ${riverAlignedBorderData.report.totalVertices} vertices nudged toward a river (max ${riverAlignedBorderData.report.maxSnapWorld.toFixed(1)} world units).`);
  if (process.env.BORDER_ALIGN_DEBUG) {
    console.log(JSON.stringify(riverAlignedBorderData.report.largestSnaps, null, 2));
  }
  const bankField = buildBankField(
    provinceIds, ID_WIDTH, ID_HEIGHT, WORLD_WIDTH, WORLD_HEIGHT, terrainTopology, riverMask,
  );
  const oceanDistance = hydrology ? shelfDistance(terrainLandField, FIELD_WIDTH, FIELD_HEIGHT)
    : distanceToValue(terrainLandField, FIELD_WIDTH, FIELD_HEIGHT, 1);
  for (let y = 0; y < FIELD_HEIGHT; y += 1) {
    const v = y / Math.max(1, FIELD_HEIGHT - 1);
    for (let x = 0; x < FIELD_WIDTH; x += 1) {
      const index = y * FIELD_WIDTH + x, offset = index * 4;
      if (!terrainLandField[index]) {
        surface[offset + 2] = Math.round(clamp(oceanDistance[index] / 42, 0, 1) * 255);
        continue;
      }
      surface[offset] = terrainField[index];
      surface[offset + 1] = biomeField[index];
      surface[offset + 2] = Math.round(fbm(x / FIELD_WIDTH, v) * 255);
      surface[offset + 3] = 255;
    }
  }
  console.log('Meshing movement and visual rivers...');
  const waterways = buildTerrainAwareWaterways({
    visualMask: visualRivers.mask,
    networkData, connectionData, provinceIds, idWidth: ID_WIDTH, idHeight: ID_HEIGHT, heights,
    heightWidth: FIELD_WIDTH, heightHeight: FIELD_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
    levelAt: riverProfiles?.levelAt,
  });
  visualRivers.report.surface = waterways.report.visualSurface.surface;
  visualRivers.report.surfaceHeightRange = waterways.report.visualSurface.heightRange;
  visualRivers.report.maximumSurfaceGrade = waterways.report.visualSurface.maximumLocalGrade;

  const waterwayField = new Uint8Array(ID_WIDTH * ID_HEIGHT * 2);
  for (let index = 0; index < provinceIds.length; index += 1) {
    waterwayField[index * 2] = waterways.mask[index];
    waterwayField[index * 2 + 1] = visualRivers.mask[index];
  }

  console.log('Compiling direct province-center roads and city placement...');
  const infrastructure = buildInfrastructure({
    borderData, connectionData, networkData, provinces: metadata.provinces, heights, landField,
    fieldWidth: FIELD_WIDTH, fieldHeight: FIELD_HEIGHT, roadFieldWidth: ID_WIDTH, roadFieldHeight: ID_HEIGHT,
    worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
  });
  let campaignSurface;
  if (hydrology) {
    // Reuse the canonical coordinates even when a graded river cut has
    // changed the renderer's local choice of which route would be visible.
    const campaign = HYDROLOGY_ONLY ? FINAL_OUTPUT : OUTPUT;
    campaignSurface = await readFile(path.join(campaign, 'surface.rgba8'));
    const network = JSON.parse(await readFile(path.join(campaign, 'road-network.json'), 'utf8'));
    const bytes = await readFile(path.join(campaign, 'road-centerlines.f32'));
    const centers = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    const geo = {
      heights, surface, width: FIELD_WIDTH, height: FIELD_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
      roads: centers, waterways: waterways.vertices,
    };
    sculptLandscape(geo);
    const lanes = buildCampaignRoads({
      ...geo, network, centers, waterwayField,
      coastField: bankField.field, coastWidth: ID_WIDTH, coastHeight: ID_HEIGHT,
    });
    Object.assign(infrastructure, lanes, { roadNetwork: network, roadCenterlines: centers });
    infrastructure.stats.hiddenRoads = network.edges.filter(edge => edge.dotted).length;
    infrastructure.stats.emittedRoads = network.edges.length - infrastructure.stats.hiddenRoads;
    infrastructure.stats.bridges = lanes.bridges.length;
    infrastructure.roadReport = { ...JSON.parse(await readFile(path.join(campaign, 'world-generation-report.json'), 'utf8')).roads,
      bridges: lanes.bridges };
    const bridge = lanes.bridges.filter(span => span.straightness > 0.985).sort((a, b) => b.length - a.length)[0];
    if (bridge) infrastructure.showcases.bridge = [bridge.x, bridge.z];
    console.log(`Draped ${network.edges.length} campaign routes with ${lanes.bridges.length} masonry bridges.`);
  }
  const placementClearance = infrastructure.roadClearance.slice();
  for (let index = 0; index < placementClearance.length; index += 1) {
    placementClearance[index] = Math.max(placementClearance[index], waterways.clearance[index], visualRivers.clearance[index]);
  }
  const capitalProvinceIds = new Set(countries.map((country) => country.capitalProvinceId));
  console.log(`Marking ${capitalProvinceIds.size} capital provinces for a building-density boost.`);
  const provinceDetails = {
    version: 1,
    provinces: metadata.provinces.map((province) => ({
      id: province.province_id,
      center: [province.center_x, province.center_y],
      terrainId: province.terrain_type_id,
      visualBiome: province.visual_terrain_tag ?? '',
      population: province.population ?? 0,
      coastal: province.coastal_flag,
    })),
  };

  const generatedInstances = hydrology ? districts({
    provinces: provinceDetails.provinces, provinceIds, heights, surface, campaignSurface, coastField: bankField.field, waterwayField,
    width: FIELD_WIDTH, height: FIELD_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
    coastWidth: ID_WIDTH, coastHeight: ID_HEIGHT, wrapX: !EUROPE, capitalProvinceIds,
    network: infrastructure.roadNetwork, centers: infrastructure.roadCenterlines,
  }) : buildInstances(
    metadata.provinces, geometryById, provinceIds, areaCounts, placementClearance, infrastructure.cityPlans, capitalProvinceIds,
  );
  if (hydrology) {
    Object.assign(infrastructure.showcases, generatedInstances.showcases);
    const { districts, settlements } = generatedInstances.audit;
    console.log(`Planned ${settlements} towns, ${districts.ports} quays and ${districts.placed} construction sites.`);
  } else console.log(`Rejected ${generatedInstances.audit.rejectedCoastalFootprints} building footprints overlapping open water across ${generatedInstances.audit.coastalProvincesAffected} coastal provinces.`);
  const treeChunks = hydrology
    ? chunkInstanceRecords(generatedInstances.trees, (data, offset) => data[offset + 3], FLORA.length)
    : chunkInstanceRecords(generatedInstances.trees, (data, offset) => data[offset + 3] === 2 ? 1 : 0, 2);
  const buildingChunks = chunkInstanceRecords(generatedInstances.buildings, (data, offset) => Math.round(data[offset + 7]),
    hydrology ? TOWN_MESHES.length : 8);
  const dressing = hydrology ? generatedInstances : infrastructure;
  const lampChunks = chunkInstanceRecords(dressing.lamps);
  const barrierChunks = chunkInstanceRecords(dressing.barriers);
  const signChunks = chunkInstanceRecords(dressing.signs);
  const trees = treeChunks.data;
  const buildings = buildingChunks.data;
  const borderChunks = chunkLineRecords(buildBorders(riverAlignedBorderData, heights));
  const borders = borderChunks.data;
  console.log('Precomputing terrain normals, navigation channels, material albedo, and prop occlusion...');
  const terrainNormals = buildTerrainNormals({
    heights, width: FIELD_WIDTH, height: FIELD_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
  });
  const navigationField = buildNavigationField(infrastructure.roadField, waterwayField);
  const terrainAlbedo = await (hydrology ? buildSceneAlbedo : buildBakedTerrainAlbedo)({
    textureDirectory: TEXTURES, heights, surface,
    coastField: bankField.field, coastWidth: ID_WIDTH, coastHeight: ID_HEIGHT,
    width: FIELD_WIDTH, height: FIELD_HEIGHT, worldWidth: WORLD_WIDTH, worldHeight: WORLD_HEIGHT,
    trees, buildings,
  });

  const provinceRecords = metadata.provinces.map((province) => ({
    id: province.province_id,
    name: province.name,
    terrain: province.terrain_type,
  }));
  let maxHeight = 0;
  for (const height of heights) maxHeight = Math.max(maxHeight, height);

  const worldGenerationReport = {
    version: 'world-generation-v13',
    topography: topographyReport,
    banks: bankField.report,
    waterways: waterways.report,
    visualRivers: visualRivers.report,
    roads: infrastructure.roadReport,
    movementGraph: {
      landConnections: connectionData.segments.filter((segment) => segment.medium === 'land').length,
      legacyWaterCrossingFlags: suppressedLandConnections.size,
    },
    props: hydrology ? generatedInstances.audit : {
      rejectedCoastalFootprints: generatedInstances.audit.rejectedCoastalFootprints,
      coastalProvincesAffected: generatedInstances.audit.coastalProvincesAffected,
    },
  };

  const manifest = {
    version: 13,
    source: { mapId: mapMetadata.map_id, mapVersion: mapMetadata.map_version },
    generatedSeed: SEED,
    world: { width: WORLD_WIDTH, height: WORLD_HEIGHT, overlapX: mapMetadata.overlap_x, wrapX: !EUROPE },
    fields: {
      height: { url: 'height.f32', width: FIELD_WIDTH, height: FIELD_HEIGHT, format: 'r32float' },
      surface: { url: 'surface.rgba8', width: FIELD_WIDTH, height: FIELD_HEIGHT, format: 'rgba8uint' },
      terrainNormal: { url: 'terrain-normal.rg8', width: FIELD_WIDTH, height: FIELD_HEIGHT, format: 'rg8snorm' },
      terrainAlbedo: {
        url: 'terrain-albedo.rgba8', width: FIELD_WIDTH, height: FIELD_HEIGHT,
        format: 'rgba8unorm-srgb', mipLevelCount: terrainAlbedo.mipLevelCount,
      },
      navigation: { url: 'navigation.rgba8', width: ID_WIDTH, height: ID_HEIGHT, format: 'rgba8unorm' },
      coast: { url: 'coast.rg8', width: ID_WIDTH, height: ID_HEIGHT, format: 'rg8unorm' },
      provinceIds: { url: 'province-ids.u16', width: ID_WIDTH, height: ID_HEIGHT, format: 'r16uint' },
    },
    buffers: {
      borders: { url: 'borders.f32', count: borders.length / 8, stride: 8 },
      connections: { url: 'connections.f32', count: connections.length / 8, stride: 8, lazy: true },
      roadCenterlines: { url: 'road-centerlines.f32', count: infrastructure.roadCenterlines.length / 2, stride: 2 },
      roadVertices: { url: 'road-vertices.f32', count: infrastructure.roadVertices.length / 9, stride: 9 },
      roadIndices: { url: 'road-indices.u32', count: infrastructure.roadIndices.length, stride: 1 },
      hiddenConnectionVertices: { url: 'hidden-connection-vertices.f32', count: infrastructure.hiddenConnectionVertices.length / 9, stride: 9 },
      hiddenConnectionIndices: { url: 'hidden-connection-indices.u32', count: infrastructure.hiddenConnectionIndices.length, stride: 1 },
      waterwayVertices: { url: 'waterway-vertices.f32', count: waterways.vertices.length / 10, stride: 10 },
      waterwayIndices: { url: 'waterway-indices.u32', count: waterways.indices.length, stride: 1 },
      waterwayNetworkLines: { url: 'waterway-network-lines.f32', count: waterways.networkLines.length / 8, stride: 8, lazy: true },
      ...(hydrology && {
        sites: { url: 'sites.f32', count: generatedInstances.sites.length / SITE_STRIDE, stride: SITE_STRIDE },
        channels: { url: 'channels.f32', count: waterways.channels.length / 6, stride: 6 },
      }),
      trees: { url: 'trees.f32', count: trees.length / 8, stride: 8 },
      buildings: { url: 'buildings.f32', count: buildings.length / 8, stride: 8 },
      lamps: { url: 'lamps.f32', count: lampChunks.data.length / 8, stride: 8 },
      barriers: { url: 'barriers.f32', count: barrierChunks.data.length / 8, stride: 8 },
      signs: { url: 'signs.f32', count: signChunks.data.length / 8, stride: 8 },
    },
    terrain: {
      chunksX: 32, chunksY: 16, gridResolution: 49, maxHeight,
      ...(hydrology && { sceneryVersion: 1,
        // Reference published samples so a flat client can draw the same
        // physical spans without fetching the road mesh or the audit.
        bridgeSpans: infrastructure.bridges.map(({ edge, from, to, gaps }) => ({ edge, from, to, gaps })),
        shorelineChunks: findShorelineChunks(terrainTopology, riverMask, ID_WIDTH, ID_HEIGHT, 32, 16, !EUROPE) }),
    },
    infrastructureChunks: { ...infrastructure.chunkRanges, waterways: waterways.chunkRanges },
    borderChunks: {
      chunksX: borderChunks.chunksX,
      chunksY: borderChunks.chunksY,
      ranges: borderChunks.ranges,
    },
    propChunks: {
      chunksX: 32, chunksY: 16,
      trees: treeChunks.ranges, buildings: buildingChunks.ranges,
      lamps: lampChunks.ranges, barriers: barrierChunks.ranges, signs: signChunks.ranges,
    },
    reports: { generation: { url: 'world-generation-report.json', version: worldGenerationReport.version } },
    sidecars: {
      provinceDetails: { url: 'province-details.json', version: provinceDetails.version },
      roadNetwork: { url: 'road-network.json', version: infrastructure.roadNetwork.version },
    },
    politics: {
      owners: { url: 'province-owners.u32', count: provinceOwners.length, stride: 1 },
      adjacency: { url: 'province-adjacency.u32', count: provinceAdjacency.length / 2, stride: 2 },
      labelData: { url: 'province-label-data.f32', count: provinceLabelData.length / 3, stride: 3 },
      countries,
    },
    showcases: { ...infrastructure.showcases, ...waterways.showcases },
    counts: {
      provinces: provinceRecords.length,
      countries: countries.length,
      borders: borders.length / 8,
      trees: trees.length / 8,
      buildings: buildings.length / 8,
      connections: connections.length / 8,
      roadNetworkNodes: infrastructure.roadNetwork.nodes.length,
      roadNetworkEdges: infrastructure.roadNetwork.edges.length,
      roadCenterlinePoints: infrastructure.roadCenterlines.length / 2,
      legacyWaterCrossingFlags: suppressedLandConnections.size,
      ...waterways.stats,
      ...visualRivers.stats,
      ...infrastructure.stats,
      lamps: lampChunks.data.length / 8,
      barriers: barrierChunks.data.length / 8,
      signs: signChunks.data.length / 8,
    },
    provinces: provinceRecords,
  };

  const renderArtifacts = {
    'height.f32': heights,
    'surface.rgba8': surface,
    'terrain-normal.rg8': terrainNormals,
    'terrain-albedo.rgba8': terrainAlbedo.data,
    'navigation.rgba8': navigationField,
    'coast.rg8': bankField.field,
    'borders.f32': borders,
    'road-vertices.f32': infrastructure.roadVertices,
    'road-indices.u32': infrastructure.roadIndices,
    'hidden-connection-vertices.f32': infrastructure.hiddenConnectionVertices,
    'hidden-connection-indices.u32': infrastructure.hiddenConnectionIndices,
    'waterway-vertices.f32': waterways.vertices,
    'waterway-indices.u32': waterways.indices,
    'waterway-network-lines.f32': waterways.networkLines,
    ...(hydrology && { 'sites.f32': generatedInstances.sites, 'channels.f32': waterways.channels }),
    'trees.f32': trees,
    'buildings.f32': buildings,
    'lamps.f32': lampChunks.data,
    'barriers.f32': barrierChunks.data,
    'signs.f32': signChunks.data,
  };
  const gameplayArtifacts = {
    'province-ids.u16': provinceIds,
    'province-owners.u32': provinceOwners,
    'province-adjacency.u32': provinceAdjacency,
    'province-label-data.f32': provinceLabelData,
    'connections.f32': connections,
    'road-centerlines.f32': infrastructure.roadCenterlines,
  };
  await Promise.all([
    ...Object.entries(hydrology ? renderArtifacts : { ...renderArtifacts, ...gameplayArtifacts }).map(
      ([name, data]) => writeTypedArtifact(output, name, data),
    ),
    writeFile(path.join(output, 'world-generation-report.json'), `${JSON.stringify(worldGenerationReport, null, 2)}\n`),
    ...(!hydrology ? [
      writeFile(path.join(output, 'province-details.json'), `${JSON.stringify(provinceDetails)}\n`),
      writeFile(path.join(output, 'road-network.json'), `${JSON.stringify(infrastructure.roadNetwork)}\n`),
    ] : []),
    writeFile(path.join(output, 'world.json'), `${JSON.stringify(manifest)}\n`),
  ]);
  console.log(`World assets ready: ${provinceRecords.length} provinces, ${waterways.stats.riverSystems} river systems, ${waterways.stats.canalSystems} canals, ${infrastructure.stats.logicalRoads} logical roads (${infrastructure.stats.emittedRoads} visible, ${infrastructure.stats.hiddenRoads} hidden), ${trees.length / 8} trees, ${buildings.length / 8} buildings.`);
}

async function main() {
  const finalDir = HYDROLOGY_ONLY ? path.join(FINAL_OUTPUT, 'hydrology') : FINAL_OUTPUT;
  const backupDir = HYDROLOGY_ONLY ? path.join(FINAL_OUTPUT, '.hydrology-previous') : BACKUP_OUTPUT;
  for (const target of [finalDir, OUTPUT, backupDir]) assertManagedOutput(target);
  await recoverInterruptedPromotion(finalDir, backupDir);
  await rm(OUTPUT, { recursive: true, force: true });
  if (HYDROLOGY_ONLY) {
    const campaign = JSON.parse(await readFile(path.join(FINAL_OUTPUT, 'world.json'), 'utf8'));
    await compileMap(OUTPUT, true);
    const scene = JSON.parse(await readFile(path.join(OUTPUT, 'world.json'), 'utf8'));
    if (scene.version !== campaign.version || scene.source.mapId !== campaign.source.mapId
      || scene.source.mapVersion !== campaign.source.mapVersion || scene.generatedSeed !== campaign.generatedSeed) {
      throw new Error('The water presentation belongs to a different campaign map.');
    }
    await promoteStagedDirectory(finalDir, backupDir);
    return;
  }
  await compileMap(OUTPUT, false);
  // The campaign identity includes its original fields and manifest. Publish
  // the new render scene alongside them so active campaigns can load it.
  await compileMap(path.join(OUTPUT, 'hydrology'), true);
  await validateStagedWorld();
  await promoteStagedDirectory(finalDir, backupDir);
  await generateCampaignMap(FINAL_OUTPUT, path.join(PUBLIC, 'menu', `campaign-${PACKAGE_NAME}-ids.u16`));
  if (!EUROPE) await generateCampaignMap();
}

main().catch(async (error) => {
  // Keep a finished stage available if Windows delays its publication.
  if (!await exists(path.join(OUTPUT, 'world.json'))) {
    await rm(OUTPUT, { recursive: true, force: true }).catch(() => undefined);
  }
  console.error(error);
  process.exitCode = 1;
});
