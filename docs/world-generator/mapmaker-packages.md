# Mapmaker campaign packages

## Active World and Europe campaigns

After `npm ci`, `npm run build:maps` compiles the checked-in exports in `material/campaigns` offline. Use `npm run build:world` or `npm run build:europe` for one campaign. The build checks the map ID and manifest SHA-256 against [campaign-maps.json](../../campaign-maps.json), then verifies each decompressed file against the manifest. Missing or damaged inputs fail the build.

The compiler installs the unchunked packages into `.mapmaker/campaigns/world` and `.mapmaker/campaigns/europe`. Both game services load these packages by default. Local Vite serves them at `/world` and `/europe`, and the frontend build copies and chunks the same packages for static hosting. The client verifies gameplay bytes against the server's artifact descriptor.

To reproduce the tracked exports, run `npm run regenerate:maps`. This fetches the locked Mapmaker revision, installs its locked dependencies, and prepares each campaign from checksum-validated Earth sources. It generates with the pinned seed and surface width, runs strict scenario validation, verifies the reviewed export manifest and every declared file, then writes gzip-compressed material and the original manifest. Set `MAPMAKER_EARTH_CACHE` to reuse a directory of source downloads during regeneration. For a build using separately supplied exports, set `MAPMAKER_EXPORTS` to their parent directory, with one directory per pinned map ID.

```sh
npm run build:legacy-maps
npm run build:maps
node --import tsx scripts/qa/mapmaker-campaign-audit.mjs .mapmaker/campaigns/world public/world artifacts/world-runtime
node --import tsx scripts/qa/mapmaker-campaign-audit.mjs .mapmaker/campaigns/europe public/europe artifacts/europe-runtime
node --import tsx scripts/qa/mapmaker-campaign-browser.mjs .mapmaker/campaigns/world artifacts/world-client Japan
node --import tsx scripts/qa/mapmaker-campaign-browser.mjs .mapmaker/campaigns/europe artifacts/europe-client 'United Kingdom'
```

The integration checks use local account and socket fixtures. The standard WebSocket routes still require the [private authentication package](../private-backend-install.md). See the [deployment notes](../deployment.md#build-order) for save isolation and rollback.

## Isolated packages

The compiler accepts a local Mapmaker material directory through `MAPMAKER_MATERIAL`. It verifies the versioned input manifest and SHA-256 of every declared input, then builds an immutable package under `.mapmaker/worlds/<map-id>`. Rebuilding the same identity requires a different checkout or removing the existing local test package explicitly. The production compiler paths and campaign menu assets are separate.

```sh
MAPMAKER_MATERIAL=/absolute/path/to/eld-material node scripts/build/build-world.mjs
MAPMAKER_TEST_PACKAGE=.mapmaker/worlds/<map-id> ./node_modules/.bin/vitest run \
  tests/game/mapmaker-raster.test.mjs tests/game/mapmaker-campaign.test.ts
```

The generated package uses the authored extent, seed, resolution, positive-length topology and explicit outer/inner rings. The canonical road builder consumes authored centerlines. Generated movement records retain source node IDs so short shoreline links survive graph assembly. A land approach links the province anchor to its shore, an explicit transition crosses to water, and sea lanes continue from there. Generated bounded raster lookup, road geometry and naval transit use bounded coordinates. Server package identity includes adjacency, authored routes and resource potential. Legacy worlds continue to use their existing paths and artifact identities.

The Eld Strait opening smoke test exercises the server loader and `GameRuntime` directly. It checks all province anchors, starting economies and armies, resource and adjacency hashing, and a real move order from Serrin to its offshore territory.
