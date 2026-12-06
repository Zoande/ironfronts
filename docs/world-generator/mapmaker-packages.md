# Isolated Mapmaker packages

The compiler accepts a local Mapmaker material directory through `MAPMAKER_MATERIAL`. It verifies the versioned input manifest and SHA-256 of every declared input, then builds an immutable package under `.mapmaker/worlds/<map-id>`. Rebuilding the same identity requires a different checkout or removing the existing local test package explicitly. The production compiler paths and campaign menu assets are separate.

```sh
MAPMAKER_MATERIAL=/absolute/path/to/eld-material node scripts/build/build-world.mjs
MAPMAKER_TEST_PACKAGE=.mapmaker/worlds/<map-id> ./node_modules/.bin/vitest run \
  tests/game/mapmaker-raster.test.mjs tests/game/mapmaker-campaign.test.ts
```

The generated package uses the authored extent, seed, resolution, positive-length topology and explicit outer/inner rings. The canonical road builder consumes authored centerlines. Generated movement records retain source node IDs so short shoreline links survive graph assembly. A land approach links the province anchor to its shore, an explicit transition crosses to water, and sea lanes continue from there. Generated bounded raster lookup, road geometry and naval transit use bounded coordinates. Server package identity includes adjacency, authored routes and resource potential. Legacy worlds continue to use their existing paths and artifact identities.

The opening smoke test exercises the server loader and `GameRuntime` directly. It checks all province anchors, starting economies and armies, resource and adjacency hashing, and a real move order from Serrin to its offshore territory. Campaign catalog and online deployment work belong to subsequent integration. The full backend development setup requires the separate [private authentication package](../private-backend-install.md).
