# The campaign miniature workshop

[Design list](../../WIP/campaign-art/roster.md) · [In-game captures](../../WIP/assets/campaign/README.md)

The editable source is the TypeScript in this directory. The delivery files in `public/models/campaign` are standard glTF 2.0 binaries compressed with gzip. Each file contains three mesh scenes, one armature, actions, a shared material and named sockets. All three scenes are at the same origin. Use one at a time in Blender.

## Rebuild or inspect a design

From the repository root, after installing the project's dependencies, run the following for the first two families.

```sh
npm run build:collection -- armored-car transport
npm run build:collection -- --editable armored-car-l5 transport-l4
node_modules/.bin/vitest run tests/assets/campaign-collection.test.ts
```

The editable command writes uncompressed GLBs with their material sheets in `artifacts/editable`. Keep the texture files next to the GLBs when importing. Run the following to assemble a self-contained .blend file for editing, with actions, texture images, an orthographic camera, contact sheet and empty objects for the named sockets. Replace the family with a different one or add `--level 3` for one model. Omit `--render` to skip Cycles.

```sh
blender --background --factory-startup --python-exit-code 1 --python unit-art/collection/studio.py -- armored-car --render
```

The result is in `artifacts/collection`. The studio opens with the closest mesh visible. The other meshes are hidden in the Outliner. The studio renders are for checking proportions and materials. The WebGPU renderer supplies its own sun, terrain, weather and motion in play.

## Conventions

- Use local metres, Y up, +Z forward. Put the tire contact or waterline at y = 0. Keep joint names, attachment points, stride and skin order invariant across all three distances.
- An active design has a catalog ID. A packed plane retains its visible airframe ID. A level of zero denotes an undisclosed transport or truck. The numerical lookup keys are local to the renderer.
- The eight by eight atlas carries base color, roughness, metallic response and normal detail. The owner tile is reserved for insignia. Baked vertex colors contain linear ambient visibility. Actual sunlight is dynamic.
- `Sculpt` authors closed solids and lofted sections. A bone pivot is bound in model coordinates. A child animation channel uses the offset from its parent. The exporter writes inverse bind matrices and normalized integer UVs, colors and weights.
- The boarding side of a freighter faces +X. The center bay stays free of rigging. Crew, vehicles and their shadows belong to the projected scene.
- Keep generated files in sync with their source. When changing a common paint, rig or geometry routine, rebuild every affected family. Changes made to an exported Blender file alone will be replaced by the next source build.
