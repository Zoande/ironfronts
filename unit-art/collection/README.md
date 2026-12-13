# The campaign miniature workshop

[All studio lineups](../../WIP/assets/collection/README.md) · [Design list](../../WIP/campaign-art/roster.md) · [In-game captures](../../WIP/assets/campaign/README.md)

The editable source is the TypeScript in this directory. The delivery files in `public/models/campaign` are standard glTF 2.0 binaries compressed with gzip. Each file contains three mesh scenes, one armature, actions, a shared material and named sockets. All three scenes are at the same origin. Use one at a time in Blender.

The collection contains 104 researched unit models, five transport levels, 28 packed airframes, a neutral ship and a covered truck. The 139 GLBs provide 417 distance meshes. The maps share the entire set. Only visible designs need the detailed download.

## Rebuild or inspect a design

Run `npm run build:collection` to regenerate the complete set from the repository root. The optional filters select families or individual IDs. A bare air family includes its packed and flying models. Use `--packed` or `--deployed` to limit the selection.

```sh
npm run build:collection -- armored-car transport
npm run build:collection -- --packed naval-bomber
npm run build:collection -- --editable armored-car-l5 transport-l4
node_modules/.bin/vitest run tests/assets/campaign-*.test.ts
```

The full build measures the travelling wheel and track envelopes in `axles.json`. After changing one vehicle, run `node --import tsx unit-art/collection/axles.mjs` to refresh that table without re-exporting all meshes. Its columns give the half-width and half-length for clearance, the wheel contact patch, and for towed designs, the parked assembly.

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

## Portraits

`npm run build:cards` runs a small Cycles light stage in Blender 4.3. Rebuild the campaign GLBs first if a unit has changed. Blender imports the highest-detail mesh, including its material sheets. For buildings the exporter sends the same completed geometry and palette used in districts. The 448 px transparent WebP studies in `public/models/cards` are loaded individually in the HUD. They do not require Blender or a 3D context at runtime.

- Re-render one study or a whole family with `npm run build:cards -- infantry-l7 shipyard packed-medium-bomber-l3`.
- Select a local executable with `BLENDER` and direct experiments to a separate directory with `IRONFRONTS_CARDS`. Scratch quality controls are `IRONFRONTS_CARD_SIZE` and `IRONFRONTS_CARD_SAMPLES`. Default production settings are 448 and 36.

## Overhead motion

Run `npm run build:overhead` after rebuilding the campaign GLBs. This step requires FFmpeg with libwebp. The software rasterizer takes its poses, stride length and skylight from the same GLB that drives the campaign. Each design gets a transparent WebP sheet, sampled at three times the final resolution before resolving coverage. `overhead-spans.json` stores the metre span, stride, half width, half length and above-ground height of each design. The last three measurements also define its oriented selection volume. A small companion file, `effect-anchors.json`, carries the same wingtip and particle attachment locations for the flat renderer and cold loads. Walk and retreat follow distance travelled. The final carriage levels have a separate uncoupling sequence. Packed airframes, undisclosed transports and trucks each have their own view.
