# Mapmaker Europe review

The generated package compiles through the normal world compiler into `.mapmaker/worlds/<map-id>`. The packaged map owns its province and tactical graph, resource-potential sidecar, and country-picker raster. Rendering uses the authored river centerlines as visual terrain overlays while preserving the land movement graph. The existing production package names and files remain available.

The source presets, map previews and evaluation are in the [Mapmaker review](https://github.com/Zoande/mapmaker/blob/main/docs/europe-at-war-refinement.md).

## Compile and verify

Export the review seed with Mapmaker's Europe resource profile at surface width 2048. Run the following from the Ironfronts repository, using the map ID printed by the compiler and a locally compiled `public/europe` reference.

```sh
MAP_KIND=europe MAPMAKER_MATERIAL=/absolute/path/to/europe-19482-material node scripts/build/build-world.mjs

node --import tsx scripts/qa/mapmaker-europe-audit.mjs \
  .mapmaker/worlds/<map-id> public/europe artifacts/mapmaker-runtime

IRONFRONTS_BROWSER=/usr/bin/chromium node --import tsx scripts/qa/mapmaker-campaign-browser.mjs \
  .mapmaker/worlds/<map-id> artifacts/mapmaker-client "United Kingdom"
```

The runtime audit loads the final immutable assets and compares road lengths, opening production and travel with the reference. It verifies all original factions and each faction's province and five-city eligibility counts, samples territorial overlap, and checks that compiled sea routes follow the Bosphorus and Dardanelles. It also checks all major-power spawns and legal expansion orders and runs an offshore British order through sailing and disembarkation. The shortest-path travel samples use the same pricing as the game planner on a graph with diplomacy omitted.

The browser test runs the real lobby and battlefield in Chromium. It selects a country by clicking its pixel in the generated raster, starts a campaign, selects an opening army and uses the Move command to enter an adjacent friendly province. The test verifies the accepted order on the server and in the client state. Test-only account and transport fixtures provide the login and WebSocket frames, backed by the local game runtime. The harness records the renderer at startup and after inspection, artifact responses, errors and screenshots. Set `IRONFRONTS_EXPECT_RENDERER=webgpu` to require WebGPU throughout inspection or `IRONFRONTS_EXPECT_RENDERER=canvas2d` to exercise the Canvas 2D renderer by itself. The harness substitutes empty responses for external music to keep this test independent of music hosting.
