# Ironfronts aircraft miniatures

[Watch the flight study](flight-study.mp4) for a close view of each aircraft cruising, banking left and banking right. The final formation shows their relative size. The reel plays the exported GLBs in a standalone viewer.

![Angled portraits and common-scale overhead views of the fighter, medium bomber and heavy bomber](aircraft-study.png)

| Aircraft | Blender master | Near / mid / far triangles | Span in scene units | Flight cycle |
| --- | --- | --- | ---: | ---: |
| Light fighter | [Open master](light-fighter/light-fighter.blend) | 2,590 / 858 / 242 | 11.9 | 3 seconds |
| Medium bomber | [Open master](medium-bomber/medium-bomber.blend) | 3,898 / 1,138 / 312 | 19.2 | 4 seconds |
| Heavy bomber | [Open master](heavy-bomber/heavy-bomber.blend) | 6,026 / 1,698 / 420 | 29.4 | 5 seconds |

The fighter has a compact single-engine body, tapered wingtips and paired recognition bands. The medium bomber has a glazed nose, broad canopy, two nacelles and one large fin. The heavy bomber has a deeper fuselage, four nacelles, a nearly straight inboard wing and twin fins.

Each family directory contains the editable Blender 4.3.2 master and three independently downloadable GLBs. Every LOD has one skinned primitive, one material and the same joint layout within its family. A small embedded preview of the shared land atlas lets each export open on its own.

## Motion

Select `Cruise`, `BankLeft` or `BankRight` in the Blender Action Editor. Each cycle plays in place. The fighter reaches 39 degrees of bank, the medium bomber 28 and the heavy bomber 21. Propellers turn continuously. At near and mid detail, the ailerons deflect during entry and recovery, and the elevators trim the turn. The far meshes carry the body and propeller motion.

## Rebuild and review

Run these commands from the repository root:

```sh
blender -b --python-exit-code 1 -P unit-art/source/aircraft/build.py
python3 unit-art/source/aircraft/verify.py
blender -b --python-exit-code 1 -P unit-art/source/aircraft/studio.py -- /tmp/ironfronts-aircraft-stills
python3 unit-art/source/aircraft/sheet.py /tmp/ironfronts-aircraft-stills
npm ci --prefix unit-art/source/aircraft
node unit-art/source/aircraft/reel.mjs
```

The sheet uses Pillow. The reel uses Chromium, FFmpeg and the dependencies in the review directory. Set `IRONFRONTS_BROWSER` if Chromium is installed somewhere other than `/usr/bin/chromium`. The game integration is outside this art package.
