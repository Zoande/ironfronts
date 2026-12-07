# World at War Mapmaker review

Export the selected World at War seed from Mapmaker with its resource profile and surface width 2048. The Mapmaker manifest declares a periodic horizontal axis. The compiler builds the package in the isolated `.mapmaker/worlds` directory.

```sh
MAP_KIND=world MAPMAKER_MATERIAL=/absolute/path/to/world-19482-material node scripts/build/build-world.mjs

node --import tsx scripts/qa/mapmaker-campaign-audit.mjs \
  .mapmaker/worlds/<map-id> public/world artifacts/mapmaker-world-runtime

IRONFRONTS_BROWSER=/usr/bin/chromium IRONFRONTS_EXPECT_RENDERER=canvas2d \
  node --import tsx scripts/qa/mapmaker-campaign-browser.mjs \
  .mapmaker/worlds/<map-id> artifacts/mapmaker-world-client Japan
```

The campaign audit checks the original faction, province and source city quotas, compiled eligibility, production, road distances, connectivity and legal movement orders. It tests the five specified sea passages, wrapped province lookups, and an offshore landing. The Japan-to-Honolulu order advances the normal movement simulation through the map cut, where the audit measures positions, status, and direction of travel across consecutive ticks. Generated worlds place the four starting armies of eligible powers at their own city anchors, including cities on separate land components. The opening orders start from a restored common initial state. AI planning is disabled during the simulated moves so the results reproduce.

The browser audit opens the real World at War lobby and battlefield with a local account and WebSocket fixture. It selects a country in the compiled picker raster, inspects the renderer's world lookup across both copies of the map, checks that the battlefield presents visible pixels, and issues a movement order from the army panel. Screenshots and asset assertions are saved in the selected output directory. To run the WebGPU audit, use `IRONFRONTS_EXPECT_RENDERER=webgpu`. Headless Chromium with SwiftShader may require `IRONFRONTS_VULKAN_SURFACE=true` and `VK_DRIVER_FILES` pointing at its `vk_swiftshader_icd.json` to present frames.

The [Mapmaker World at War review](https://github.com/Zoande/mapmaker/blob/main/docs/world-at-war-review.md) records independent inputs, generated previews, measurements, and remaining gaps.
