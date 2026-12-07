# Mapmaker campaign packages

## Active World and Europe campaigns

`npm run build:maps` fetches the exact Mapmaker commit in [`campaign-maps.json`](../../campaign-maps.json), installs its locked public dependencies, downloads its pinned Earth sources, and generates both reviewed maps with seed `19482`. Each export passes strict validation and must match the pinned export manifest SHA-256. The compiler verifies every material file against that manifest. Use `npm run build:world` or `npm run build:europe` to build one campaign.

The build caches immutable exported material under `.mapmaker/material` and installs the active unchunked packages into `.mapmaker/campaigns/world` and `.mapmaker/campaigns/europe`. Both game services load these packages by default. Local Vite serves them at `/world` and `/europe`, and the frontend build copies and chunks the same packages for static hosting. The client verifies gameplay bytes against the server's artifact descriptor.

For builds using an approved cache of source downloads, set `MAPMAKER_EARTH_CACHE` to that directory. For an offline material build, set `MAPMAKER_EXPORTS` to a directory containing each verified Mapmaker export under its pinned `mapId`. Both paths still require the pinned manifest and file checksums.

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
