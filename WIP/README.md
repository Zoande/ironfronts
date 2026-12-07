# Visual studies

[Campaign unit art and build instructions](../unit-art/README.md)

[Road engagement recording](assets/engagement/road-engagement.mp4) · [Map presentation plan](map-presentation-plan.md)

[Naval bomber Blender master](assets/naval-bomber/naval-bomber.blend) · [Animated GLB](assets/naval-bomber/naval-bomber-lod0.glb). The maritime flying boat is reserved for its future unit type. Rebuild with `blender -b --python-exit-code 1 -P WIP/source/naval-bomber/build.py`.

[Campaign roster in motion](assets/roster/campaign-roster.mp4) shows the airbase, takeoff, patrol, cruiser and wheeled and tracked units in the WebGPU campaign renderer. Positions and camera moves are scripted for review. With Vite running against a built world, run these from the repository root:

```sh
node WIP/source/roster/capture.mjs /tmp/roster-frames
python3 WIP/source/roster/reel.py /tmp/roster-frames campaign-roster.mp4
```
