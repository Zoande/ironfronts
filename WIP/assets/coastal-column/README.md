# Coastal column review

[Watch the 21-second campaign recording](coastal-column.mp4)

The near column has two infantry figures, a medium tank and a field gun. The opposing column has an armored car and two militia. The opening three seconds use the playable campaign camera. The inspection camera then follows the bend, contact at 11 seconds, withdrawal at 15 seconds and the interrupted retreat at 20 seconds. Positions come from scripted visible army projections passed through the production presenter, animation system and renderer. The camera, encounter and clock are saved in the [replay source](../../source/coastal-column/capture.mjs).

## Placement checks

The replay follows canonical road edge 2608, near world position (3601, 4211). It presents all seven actors throughout. The frame audit samples the interpolated ground position and facing of each actor against the same shore and obstacle fields used for placement. It found 0 rejected poses in 2,212 actor-frame samples.

The geometry tests also turn a long hull beside an obstacle, pass a narrow dry crossing and wrap across the map seam. The crossing uses a synthetic deck-width strip of dry ground. The campaign asset has no separate bridge deck geometry for this test. The integration tests interrupt a retreat and add a tank to an existing formation while checking survivor positions and animation phases. Separate regressions cover fog reacquisition and the winner’s rally toward its province center. The Canvas 2D replay displays the existing counters across all four phases.

## Matched performance

The base is `46adee0`. The branch is `884eef6`. Each preset replays the same camera, unit projections, viewport, lighting and weather on both builds. A single Chromium SwiftShader browser runs at a time at 768 × 432. Each run renders 53 sampled frames, spaced 0.4 seconds apart on the replay clock. The table excludes the first five samples. Frame time includes presentation, rendering and waiting for the GPU queue. The interpolation audit and screenshot encoding are excluded. The sync column times the army presenter separately. Draws and triangles are medians for the whole scene. Effects are peak live instances in the sampled frames.

| Preset | Build | Frame p95 | Army sync p95 | Draws | Triangles | Peak effects |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Low | Base | 569.1 ms | 0.6 ms | 72 | 540,734 | 15 |
| Low | Branch | 526.6 ms | 1.3 ms | 72 | 540,722 | 17 |
| High | Base | 719.5 ms | 0.7 ms | 75 | 699,948 | 15 |
| High | Branch | 728.9 ms | 2.2 ms | 75 | 699,948 | 17 |

The observed p95 frame change was −7.5% on Low and +1.3% on High. Both fell within the pilot’s 10% allowance. Army sync added 0.7 ms on Low and 1.5 ms on High at p95 in this seven-actor scene. These numbers describe a software GPU. Hardware frame-rate targets and GPU memory still need a device run.

## Reproduce

Serve the checkout with Vite. Run the capture script with an output directory, preset and mode. Use the same script with `IRONFRONTS_ORIGIN` set to the other checkout to compare revisions. The encoder takes the frame directory and the destination MP4.

```sh
node WIP/source/coastal-column/capture.mjs /tmp/coastal-film high film
python WIP/source/coastal-column/reel.py /tmp/coastal-film /tmp/coastal-column.mp4
node WIP/source/coastal-column/capture.mjs /tmp/coastal-high high bench
node WIP/source/coastal-column/capture.mjs /tmp/coastal-low low bench
node WIP/source/coastal-column/capture.mjs /tmp/coastal-fallback low canvas
```
