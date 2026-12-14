# Ironfronts campaign art

Use the [collection build instructions](collection/README.md) to edit the current unit meshes, animation rigs, portraits and overhead sprites. The [catalog](collection/catalog.ts) assigns a separate design to each research level. The renderer streams the matching files from `public/models/campaign`.

For buildings and vegetation, start with the [scene dimensions](scene/catalog.ts), [plot definitions](scene/plots.ts) and [mesh builders](../src/rendering/scenery/). See [campaign rendering](../docs/client/rendering.md#props-and-infrastructure) for map generation and clearance checks.

## Earlier Blender assets

The instructions below document the original Blender sources and their standalone previews. Their mesh counts and level assignments describe the earlier roster. The client still uses the older airfield model for maps without district sites.

The source directory contains the Blender generators, texture and revision scripts, comparison renderers, and review page scripts used for these figures. The current militia generator is centered.py. The current infantry generator is make.py with refine.py. Each character uses a packed preview texture.

From the repository root, rebuild the models and animations with Blender 4.3.2:

```sh
blender -b --python-exit-code 1 --python unit-art/source/militia/centered.py -- 5
blender -b --python-exit-code 1 --python unit-art/source/infantry/make.py -- 3
blender -b unit-art/assets/militia/militia.blend --python-exit-code 1 --python unit-art/source/motion/animate.py -- militia
blender -b unit-art/assets/infantry/infantry.blend --python-exit-code 1 --python unit-art/source/motion/animate.py -- infantry
```

Source review clips are Idle, Walk, Retreat, and HurriedWalk. Forward locomotion uses in-place cycles so a game can control world movement.

## Movement review

Open the movement.mp4 comparison in assets/motion to watch both units perform all four loops. To use the interactive player, run `python3 -m http.server 3000 --directory unit-art/assets` from the repository root and open the /motion/ route. It supports pausing, cycle scrubbing, playback speed, and camera changes. The model pages are at /militia/ and /infantry/.

The two models use separate cadences. All four clips loop in place, and the walk-cycle distance is 1.08 metres for militia and 1.22 for infantry. The Retreat clip depicts tired forward travel. HurriedWalk is reserved for review. In Blender, choose an action from the Action Editor to edit its keyframes.

To rebuild the bundled preview player, run `npm install` and `npm run build` inside unit-art/source/motion. With the local preview running, video.py records the exported GLBs to MP4 using Playwright, Chromium, Pillow and FFmpeg. check_export.py verifies GLB clips and loop endpoints. verify_pose.py runs inside Blender against an animated .blend and checks foot height, limb continuity, grip alignment, and loop closure.

## Armored cars

The enclosed tan utility car is the proposed Level 1–3 design. Its assets are in `assets/armored-car/utility/`. The turreted scout car is the Level 4–8 design and lives in `assets/armored-car/`. Each has an editable Blender scene and three independently downloadable animated GLBs. These two exports belong to the original roster.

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

The rig turns the wheels independently of the hull and steers the front knuckles. The utility tire radius is 0.555 model units, and the scout tire radius is 0.485. The preview scrolls the ground by wheel circumference times the number of revolutions. In Blender, select an action in the Action Editor. To try the interactive comparison, serve `unit-art/assets` on port 3000 and open `/armored-car/`. The same folder includes the MP4 reel.

Rebuild from the repository root with Blender 4.3.2:

```sh
for variant in utility scout; do
  for lod in 0 1 2; do
    blender -b --python-exit-code 1 --python unit-art/source/armored-car/build.py -- "$lod" "$variant" animated
  done
done
python3 unit-art/source/armored-car/verify.py
```

The preview bundles Three.js locally. Run `npm install` and `npm run build` in `unit-art/source/armored-car` to rebuild it. With the local preview running, `review_ui.py` exercises the controls and `video.py` records the exported GLBs using Chromium, Playwright, Pillow and FFmpeg.

## Naval models

Watch [the transport underway](assets/naval/transport/underway.mp4) for a close inspection of its cargo wells and waterline. The [fleet reel](assets/naval/fleet.mp4) includes all four ships and ends at map zoom. Both use the game's WebGPU world renderer, campaign ocean, army formation records, production shaders and LOD selection. The capture script supplies a repeatable sea lane and a tracking camera. Individual close-ups use a lower camera altitude than ordinary play.

| Family | Near triangles | Mid | Far | Identifying feature |
| --- | ---: | ---: | ---: | --- |
| Naval transport | 3,594 | 1,062 | 160 | Two open cargo holds, paired derricks and an aft bridge |
| Destroyer | 4,238 | 1,230 | 246 | Slender bow, raised forecastle and spaced funnels |
| Battleship | 7,602 | 2,186 | 442 | Broad hull, terraced director tower and four major turret masses |
| Submarine | 2,888 | 796 | 150 | Low spindle hull, perforated casing and one sail |

The editable Blender 4.3 masters and three animated GLBs for each ship live in `assets/naval/<family>/`. The masters pack a preview of the shared base-color atlas. Each game export has one skinned primitive with atlas UVs. The game supplies its existing base color, normal and packed material maps. Forward travel is in place. The map provides translation, heading, wave height, roll and pitch. The rig adds working propeller cycles, running trim, sinking motion and, on the surface ships, ensign motion.

All presets load the same fleet meshes and wake. Low starts with the mid mesh and switches to far at 250 camera units. Medium changes detail at 144 and 480, High and Ultra at 180 and 600. The per-family triangle guard still applies. The game-ready bodies are packed in public/models/land. Masters and review tools live in this directory.

Rebuild and verify from the repository root:

```sh
blender -b --python-exit-code 1 -P unit-art/source/naval/build.py -- transport destroyer battleship submarine
python3 unit-art/source/naval/verify.py
```

With the generated campaign maps and Vite running on port 5173, record the transport with Chromium, Playwright and FFmpeg:

```sh
node unit-art/source/naval/capture.mjs transport /tmp/transport-frames 216
ffmpeg -framerate 24 -i /tmp/transport-frames/%04d.jpg -c:v libx264 -crf 17 -pix_fmt yuv420p -movflags +faststart /tmp/transport.mp4
```

The capture script also accepts `destroyer`, `battleship`, `submarine` and `fleet`. For a matched fleet run, serve the unmodified d2e679c checkout and this branch on separate ports, then run `node unit-art/source/naval/compare.mjs http://127.0.0.1:5174 http://127.0.0.1:5173 /tmp/fleet-comparison`. The script uses the repository performance harness, checks the visible instance count and checks that all four models stay resident through Low/High changes.

To regenerate both review videos, run `python3 unit-art/source/naval/reel.py /tmp/naval-frames` with Vite running. Add `--use-frames` to re-encode a completed capture.

The [matched fleet report](assets/naval/fleet-comparison.json) covers 24 visible ships at High, using the same near camera and 800 × 450 viewport. The full scene submitted 389,600 triangles with the legacy ships and 308,084 with these ships, with 37 draw calls in each run. The twelve naval mesh downloads totaled 3,921,276 and 3,088,608 bytes respectively. Chromium used SwiftShader for these measurements. The target frame time still needs a hardware GPU run.

## Field artillery and tanks

[Compare the four models at one scale](assets/land-armor/lineup.jpg) or [watch the 15-second motion reel](assets/land-armor/land-armor.mp4). Serve `unit-art/assets` with a static HTTP server and open `/land-armor/` for the interactive viewer. Select a unit, camera, mesh and movement, or drag to orbit. The map camera is a scale study in the viewer.

| Family | Near body triangles | Mid | Far | Map silhouette |
| --- | ---: | ---: | ---: | --- |
| Field artillery | 1,920 | 1,216 | 560 | Exposed wheels, notched shield and split trails |
| Light tank | 3,880 | 1,444 | 376 | Short chassis, forward turret and compact barrel |
| Medium tank | 4,500 | 1,524 | 380 | Longer hull, broad turret and exposed road wheels |
| Heavy tank | 5,380 | 1,852 | 416 | Wide skirted tracks, high box turret and three turret stripes |

Each family has an editable Blender master and three GLBs under `assets/land-armor/<family>/`. The tanks have independently rotating road wheels and moving track shoes at near and mid distances. The far meshes retain hull motion. Artillery parks with its trails down and apart, then travels barrel-first with the folded trails raised behind the wheels. In reverse it rolls toward the trails. A painted spoke tip makes the rotation visible, and hurried movement lifts low dust from each tire’s trailing contact edge. The five in-place clips are Idle, Walk, Run, Retreat and Reverse. Hurried travel kicks up dirt. Retreat produces engine smoke on the tanks.

Each body uses one skinned primitive and UVs for the existing land atlas. The embedded 256-pixel base-color image supports standalone review. Near and mid GLBs include a separate effects primitive, adding 134 and 56 triangles per tank or 80 and 32 per field piece. Far GLBs omit this primitive. These figures describe exported geometry. Game frame times and crowd rendering still require integration and measurement.

The existing land loader takes body geometry from the first mesh and shares the near joint palette across LODs. The verifier checks the body joints' indices and inverse bind transforms across all three exports. The campaign consumes the body mesh and movement clips. The campaign heavy tank uses the skirted heavy chassis. The standalone preview also shows the authored dust and smoke effects.

Rebuild in Blender 4.3.2 and verify from the repository root:

```sh
blender -b --python-exit-code 1 -P unit-art/source/land-armor/build_units.py
python3 unit-art/source/land-armor/verify.py
blender -b --python-exit-code 1 -P unit-art/source/land-armor/portraits.py
python3 unit-art/source/land-armor/lineup.py
```

The build accepts a family and optional detail level after Blender's argument separator, for example `-- heavy-tank --lod=1`. Rebuild the viewer with `npm install` and `npm run build` in `unit-art/source/land-armor`. With the viewer running, `video.py` accepts its URL and records the GLBs using Chromium, Playwright, Pillow and FFmpeg.

## Road engagement

[Watch the continuous campaign capture](../WIP/assets/engagement/road-engagement.mp4). The fixture feeds deterministic visible army projections through the normal army presenter, effect pool and WebGPU renderer. The camera follows the road near the province center. Blue militia and olive infantry place staggered canvas barricades, exchange fire, then regroup when one side withdraws. A second shot shows armored cars and tanks slowing into contact and firing in the open. The capture hides the optional dotted connection overlay to show the physical road.

Barricades are client-side scenery and have no combat modifier. Foot troops can begin placing a section before center contact. Moving vehicle representatives progressively give up their lead as an opposing center approaches. Province ownership, retreat orders, damage and visibility continue to come from the game projection.

To reproduce the movie, build the campaign world, start Vite, and use Chromium with WebGPU (SwiftShader works). The scene advances at 20 deterministic frames per second.

```sh
node WIP/source/engagement/capture.mjs /tmp/engagement/foot film
node WIP/source/engagement/capture.mjs /tmp/engagement/armor vehicles-film
python3 WIP/source/engagement/reel.py /tmp/engagement/foot /tmp/engagement/armor road-engagement.mp4
```

The same capture accepts `vehicles` for a sampled armor encounter. It asserts that neither side places a barricade. Set `IRONFRONTS_ORIGIN` or `IRONFRONTS_BROWSER` to override the local Vite origin or Chromium path.

## Development roster

The original registry covered the land formations, transport, six aircraft-related representations (four flight families, airplane truck and airbase), and four native warships. The earlier model pack lives in `public/models/land`. The maritime flying boat uses a shared blue atlas across its three LODs. [Blender master](assets/aircraft/naval-bomber/naval-bomber.blend) · [Generator](source/naval-bomber/build.py)

Aircraft use independent propellers, authored left and right banks and animated control surfaces. The campaign extends the landing gear on approach, blends between flight and the patrol orbit, and parks with the wheels on the terrain. The airplane truck carries wing panels in cradles. The cruiser uses a separate hull, recoil rig and animated screw. Its wake follows the hull dimensions. The anti-air vehicle uses its own four-wheel chassis and elevated twin mount.

To regenerate the support vehicles, field and cruiser before packing their runtime exports:

```sh
blender -b --python-exit-code 1 -P unit-art/source/land-armor/build_units.py -- anti-air airplane-truck airbase
blender -b --python-exit-code 1 -P unit-art/source/naval/build.py -- cruiser
npm run build:land-models -- anti-air airplane-truck airbase cruiser
```
