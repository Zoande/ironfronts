# Coastal combat and transport review

Both films use the campaign map, production meshes, WebGPU shaders and army presenter. The replay supplies visible army projections and timed events. Its six-second loading and unloading phases make a complete crossing watchable in one take.

| Film | What to watch |
| --- | --- |
| [Connected combat · 25 s](connected-combat.mp4) | A tank acquires a second position at 3 s. The moving cruiser fires a three-mount salvo at 12 s. The shore battery tracks an overflight from 14 s. At 20 s a bomber crosses a moving destroyer and its payload strikes the water. |
| [Working quay · 18 s](working-quay.mp4) | Infantry carry supplies while a medium tank and an aircraft truck queue. The transport leaves at 6 s, passes the headland and begins unloading at 12 s. Watch the hull turn alongside the second jetty and the same three families emerge. |

## Campaign integration

The campaign frame callback samples visible shooters and resolves their release and impact cues. Mount sockets come from the runtime GLBs. The cruiser, destroyer and battleship use their own turret pivots, barrel directions and staggered recoil. A committed round keeps its destination when the target moves. Terrain hits throw debris, water hits leave a plume and ring, and troops can react locally. The server still determines combat outcomes and visibility.

An embarkation or disembarkation projection supplies the operation clock. The presenter pairs legal ground with a berth that fits the hull, reconstructs the cargo queue and keeps the stack selectable through the handoff. Permanent quays remain at navigable port approaches. Beach transfers use a temporary ramp. The capture checks a fresh client halfway through unloading, two stacks competing for a berth and an interrupted transfer on the Canvas 2D fallback.

## Reproduce the review

Serve the checkout with Vite on port 5173. Override the address with `IRONFRONTS_ORIGIN` or the Chromium executable with `IRONFRONTS_BROWSER`. Use the saved layout for both revisions of a benchmark.

```sh
review=WIP/source/coastal-exchanges
node "$review/capture.mjs" combat /tmp/if-combat film high "$review/layout.json"
python "$review/reel.py" combat /tmp/if-combat /tmp/connected-combat.mp4
node "$review/capture.mjs" quay /tmp/if-quay film high "$review/layout.json"
python "$review/reel.py" quay /tmp/if-quay /tmp/working-quay.mp4
node "$review/capture.mjs" quay /tmp/if-port-canvas canvas low "$review/layout.json"
node "$review/capture.mjs" combat /tmp/if-combat-low bench low "$review/layout.json"
```

## Matched performance

The baseline is milestone 1 at `b9e3a19`. The branch measurement is `ad5734f`. Chromium 156 used SwiftShader WebGPU on Linux at a 720 × 405 viewport. Each preset uses the same camera, weather, event sequence and 12 Hz projection playback on both revisions. Only every sixth simulation frame is rendered for measurement. Frame time includes the presenter, render submission and waiting for the GPU queue. Screenshots and encoding are outside the measurement. The first five rendered samples are excluded, leaving 35 combat samples and 31 port samples per run. The performance combat sequence ends after the air interception. The film adds the bomber pass.

| Scene | Preset | Baseline p95 | Branch p95 | Change | Median draws, base → branch | Median triangles, base → branch | Peak effects, base → branch |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Combat | Low | 378.6 ms | 333.5 ms | -11.9% | 58 → 60 | 311,278 → 312,810 | 8 → 22 |
| Combat | High | 554.6 ms | 542.7 ms | -2.1% | 64 → 66 | 335,094 → 336,638 | 8 → 22 |
| Quay | Low | 359.8 ms | 350.7 ms | -2.5% | 58 → 62 | 293,856 → 295,593 | 0 → 14 |
| Quay | High | 575.8 ms | 552.5 ms | -4.0% | 64 → 68 | 321,340 → 322,876 | 0 → 14 |

The initial Low runs measured 443.0 ms for combat and 406.0 ms at the quay. The final pass skips fully hidden cargo and culls scenery copies against the camera. Run-to-run variance on this software adapter is substantial. These figures do not establish device frame rates or GPU memory use. Live multiplayer and hardware GPU review remain open.
