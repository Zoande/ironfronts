# Ironfronts · The same places before and after

[Campaign gallery](../README.md) · [Unit collection](../../collection/README.md) · [Original art direction](../../../campaign-art/README.md)

Each pair uses the same campaign, coordinates, distance, yaw, pitch, time and map mode. Open any frame at full size to see the streets and tree lines. These are 1280 × 720 game captures on High in Chromium with WebGPU and SwiftShader. The HUD is hidden. The new camera also takes ground elevation into account.

## World at War

| Before · [0f41e66](https://github.com/Zoande/ironfronts/commit/0f41e66) | After · [d78766f](https://github.com/Zoande/ironfronts/commit/d78766f) |
| --- | --- |
| ![The old town and scattered pines](street-before.jpg) | ![Tile roofs, a clock tower, street fronts, orchards and surrounding fields](street-after.jpg) |
| ![Old mountain crossing](mountains-before.jpg) | ![The same crossing between snow, scree and a cultivated valley](mountains-after.jpg) |
| ![Town at the junction in evening light](sunset-before.jpg) | ![Last sunlight catching roofs and the uphill side of the valley](sunset-after.jpg) |
| ![Coastal river, desert and settlement](river-before.jpg) | ![The same river with a sheltered bay and desert port](river-after.jpg) |
| ![Central Europe in the old political view](region-before.jpg) | ![Central Europe with frontier washes, engraved labels and coastal depth bands](region-after.jpg) |

## Europe at War

| Before | After |
| --- | --- |
| ![The old coastal towns](europe-city-before.jpg) | ![A town and its neighboring farms along the same road network](europe-city-after.jpg) |
| ![The old river mouth](europe-coast-before.jpg) | ![Forested riverbanks and fields on the same inlet](europe-coast-after.jpg) |

## Reproduce the comparison

Build both maps in each checkout. Serve each with Vite. Run the [capture script](../../../../scripts/qa/campaign/capture.mjs) against the new build and its [early version](https://github.com/Zoande/ironfronts/blob/aa49e3a/scripts/qa/campaign/capture.mjs) against the old build. The street view uses the original camera's minimum distance for a pitch of 0.6 radians. The comparison above uses JPEG copies of the captures.

```sh
export IRONFRONTS_ORIGIN=http://127.0.0.1:5173
export IRONFRONTS_VIEWS='{"street":{"point":"urban","zoom":141.68257573501802,"clear":true,"pitch":0.6}}'
node scripts/qa/campaign/capture.mjs artifacts/world world high street mountains sunset river region
node scripts/qa/campaign/capture.mjs artifacts/europe europe high city coast
node scripts/qa/campaign/verify-world.mjs /path/to/old/ironfronts/public
```

[The comparison](../../../../scripts/qa/campaign/verify-world.mjs) checks the full list and SHA-256 contents of the 28 deterministic files at the root of each map. It also checks the generation report after dropping three timing fields, the visual manifest against the campaign and each bridge against a visible road edge.

| Campaign | Provinces | Road nodes | Edges | Visual bridge spans |
| --- | ---: | ---: | ---: | ---: |
| World at War | 3,303 | 3,214 | 7,805 | 49 |
| Europe at War | 634 | 618 | 1,395 | 6 |

The new terrain, settlements and bridge spans live in the presentation layer. Both campaigns passed the comparison.
