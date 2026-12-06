# Ironfronts 3D overhaul

The assets directory contains the militia and infantry art review packages and a separate motion package with rigged Blender sources and animated GLBs. The land-unit packages are development assets. The naval models below are integrated into the game.

The source directory contains the Blender generators, texture and revision scripts, comparison renderers, and review page scripts used for these figures. The current militia generator is centered.py. The current infantry generator is make.py with refine.py. Each character uses a packed preview texture.

From the repository root, rebuild the models and animations with Blender 4.3.2:

```sh
blender -b --python-exit-code 1 --python WIP/source/militia/centered.py -- 5
blender -b --python-exit-code 1 --python WIP/source/infantry/make.py -- 3
blender -b WIP/assets/militia/militia.blend --python-exit-code 1 --python WIP/source/motion/animate.py -- militia
blender -b WIP/assets/infantry/infantry.blend --python-exit-code 1 --python WIP/source/motion/animate.py -- infantry
```

Source review clips are Idle, Walk, Retreat, and HurriedWalk. Forward locomotion uses in-place cycles so a game can control world movement.

## Movement review

Open the movement.mp4 comparison in assets/motion to watch both units perform all four loops. To use the interactive player, run `python3 -m http.server 3000 --directory WIP/assets` from the repository root and open the /motion/ route. It supports pausing, cycle scrubbing, playback speed, and camera changes. The model pages are at /militia/ and /infantry/.

The two models use separate cadences. All four clips loop in place, and the walk-cycle distance is 1.08 metres for militia and 1.22 for infantry. The Retreat clip depicts tired forward travel. HurriedWalk is reserved for review. In Blender, choose an action from the Action Editor to edit its keyframes.

To rebuild the bundled preview player, run `npm install` and `npm run build` inside WIP/source/motion. With the local preview running, video.py records the exported GLBs to MP4 using Playwright, Chromium, Pillow and FFmpeg. check_export.py verifies GLB clips and loop endpoints. verify_pose.py runs inside Blender against an animated .blend and checks foot height, limb continuity, grip alignment, and loop closure.

## Armored cars

The enclosed tan utility car is the proposed Level 1–3 design. Its assets are in `assets/armored-car/utility/`. The turreted scout car is the Level 4–8 design and lives in `assets/armored-car/`. Each has an editable Blender scene and three independently downloadable animated GLBs. These assignments describe the WIP art, pending game integration.

| Vehicle | Near chassis triangles | Mid | Far |
| --- | ---: | ---: | ---: |
| Utility car | 4,908 | 1,204 | 400 |
| Scout car | 5,550 | 1,854 | 520 |

Each vehicle skin uses one material and the existing shared land atlas UV layout. Each review GLB embeds reduced base-color and packed material maps to open independently. The near and mid files also carry one skinned effects mesh with an embedded puff atlas. The near mesh adds 134 effect triangles, the mid mesh adds 56, and the far mesh shows the vehicle alone. The stock game loader currently reads only the first primitive. A future integration needs to handle effects explicitly.

| Review state | GLB action | Motion |
| --- | --- | --- |
| Idle | Idle | Wheels stationary, gentle engine vibration |
| Normal drive | Walk | One forward wheel revolution per loop, light suspension travel |
| Hurried drive | Run | Two quick revolutions and stronger suspension motion, with earth flecks and dust at the back tires |
| Retreat | Retreat | One slow forward revolution while facing the escape route, with dark smoke rising from the engine-bay vents |
| Reverse | Reverse | One backward revolution |

The rig turns the wheels independently of the hull and steers the front knuckles. The utility tire radius is 0.555 model units, and the scout tire radius is 0.485. The preview scrolls the ground by wheel circumference times the number of revolutions. In Blender, select an action in the Action Editor. To try the interactive comparison, serve `WIP/assets` on port 3000 and open `/armored-car/`. The same folder includes the MP4 reel.

Rebuild from the repository root with Blender 4.3.2:

```sh
for variant in utility scout; do
  for lod in 0 1 2; do
    blender -b --python-exit-code 1 --python WIP/source/armored-car/build.py -- "$lod" "$variant" animated
  done
done
python3 WIP/source/armored-car/verify.py
```

The preview bundles Three.js locally. Run `npm install` and `npm run build` in `WIP/source/armored-car` to rebuild it. With the local preview running, `review_ui.py` exercises the controls and `video.py` records the exported GLBs using Chromium, Playwright, Pillow and FFmpeg.

## Naval models

Watch [the transport underway](assets/naval/transport/underway.mp4) for a close inspection of its cargo wells and waterline. The [fleet reel](assets/naval/fleet.mp4) includes all four ships and ends at map zoom. Both use the game's WebGPU world renderer, campaign ocean, army formation records, production shaders and LOD selection. The capture script supplies a repeatable sea lane and a tracking camera. Individual close-ups use a lower camera altitude than ordinary play.

| Family | Near triangles | Mid | Far | Identifying feature |
| --- | ---: | ---: | ---: | --- |
| Naval transport | 3,594 | 1,062 | 160 | Two open cargo holds, paired derricks and an aft bridge |
| Destroyer | 4,238 | 1,230 | 246 | Slender bow, raised forecastle and spaced funnels |
| Battleship | 7,602 | 2,186 | 442 | Broad hull, terraced director tower and four major turret masses |
| Submarine | 2,888 | 796 | 150 | Low spindle hull, perforated casing and one sail |

The editable Blender 4.3 masters and three animated GLBs for each ship live in `assets/naval/<family>/`. The masters pack a preview of the shared base-color atlas. Each game export has one skinned primitive with atlas UVs. The game supplies its existing base color, normal and packed material maps. Forward travel is in place. The map provides translation, heading, wave height, roll and pitch. The rig adds working propeller cycles, running trim, sinking motion and, on the surface ships, ensign motion.

Low uses the legacy meshes and wake. Medium, High and Ultra load the new meshes. Medium changes detail at 144 and 480 camera units, High and Ultra at 180 and 600. The family triangle guard still applies. Vite copies only the naval GLBs into the production asset tree. Masters, capture tools and videos stay in WIP.

Rebuild and verify from the repository root:

```sh
blender -b --python-exit-code 1 -P WIP/source/naval/build.py -- transport destroyer battleship submarine
python3 WIP/source/naval/verify.py
```

With the generated campaign maps and Vite running on port 5173, record the transport with Chromium, Playwright and FFmpeg:

```sh
node WIP/source/naval/capture.mjs transport /tmp/transport-frames 216
ffmpeg -framerate 24 -i /tmp/transport-frames/%04d.jpg -c:v libx264 -crf 17 -pix_fmt yuv420p -movflags +faststart /tmp/transport.mp4
```

The capture script also accepts `destroyer`, `battleship`, `submarine` and `fleet`. For a matched fleet run, serve the unmodified d2e679c checkout and this branch on separate ports, then run `node WIP/source/naval/compare.mjs http://127.0.0.1:5174 http://127.0.0.1:5173 /tmp/fleet-comparison`. The script uses the repository performance harness, checks the visible instance count and verifies all four live Low/High asset swaps.

To regenerate both review videos, run `python3 WIP/source/naval/reel.py /tmp/naval-frames` with Vite running. Add `--use-frames` to re-encode a completed capture.

The [matched fleet report](assets/naval/fleet-comparison.json) covers 24 visible ships at High, using the same near camera and 800 × 450 viewport. The full scene submitted 389,600 triangles with the legacy ships and 308,084 with these ships, with 37 draw calls in each run. The twelve naval mesh downloads totaled 3,921,276 and 3,088,608 bytes respectively. Chromium used SwiftShader for these measurements. The target frame time still needs a hardware GPU run.
