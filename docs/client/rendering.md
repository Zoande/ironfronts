# World Rendering

`WorldRenderer` is the stable renderer facade. It owns backend selection, verified world assets, camera and picking, map presentation, diagnostics, and frame scheduling. Game/UI code interacts through methods and callbacks rather than reading internal GPU state.

## WebGPU initialization

Initialization reports staged progress and performs:

1. Fetch and index `world.json`.
2. Configure wrapped world/camera bounds and minimum terrain-clearing altitude.
3. Request a WebGPU adapter using the launch preset. Low and Medium hint low power, High uses the browser default, and Ultra hints high performance. Use default and fallback adapters if needed.
4. Request `timestamp-query` only when supported and create performance query buffers.
5. Fetch required binary world fields/meshes/instances in parallel.
6. Reconstruct CPU height and province sampling fields.
7. Optionally fetch the lazy movement graph and province details for diagnostics/settlement clearance.
8. Build mutable political caches from province ownership/country colors.
9. Upload terrain, surface, normals, baked albedo, navigation, coast, province, and political textures.
10. Build material textures, layouts, bind groups, pipelines, terrain/water LOD meshes, and prop meshes.
11. Upload chunked instance layers and dynamic marker buffers.
12. Build the country-label atlas/layer.
13. Attach runtime bindings, size the canvas, and make the renderer ready.

The world descriptor comes from the authenticated game handshake. `configureWorldAssetBase` switches every manifest/artifact fetch to that declared static package.

## Canvas 2D operational map

The client chooses Canvas 2D when the browser lacks WebGPU or when WebGPU device, canvas, or resource initialization fails. Add `?renderer=canvas2d` to the main page after sign-in to force it. The Renderer tab of the World Inspector shows the active backend.

The fallback draws an orthographic relief map from the generated elevation, albedo, coast, and navigation fields. It draws road centerlines, bridges, borders and waterways, caches settlement miniatures by chunk and loads transparent unit sheets on demand. The flat map consumes the same designs and pose records for motion, attachments and selection. It skips WebGPU mesh and material downloads. The country label atlas and ownership, diplomatic color, fog contact, movement, and combat presentations use the same in-session data as the WebGPU view. Map modes, overlays, quality presets, frame rate caps, debug views, weather, and the civil clock are available in either backend.

Map inputs and army commands share the same selection logic across renderers. If an active WebGPU device is lost, the renderer changes to Canvas 2D in place and retains the camera target, campaign, and game connection. [Controls](README.md#controls)

## World representation

The generated package provides two main raster scales:

- 4096-wide province/navigation/coast fields for picking and sharp strategic features.
- 2048-wide height/surface/normal/albedo fields for terrain presentation.

World at War wraps horizontally. Europe at War uses bounded map coordinates. Rendering and picking share the campaign’s coordinate rules.

The renderer keeps CPU copies of height/province data for sampling and uses immutable generated meshes/instance records for static presentation. Province ownership is mutable and patches political color/cache regions without rebuilding terrain.

## Frame pipeline

Each animation frame updates camera and environment, refreshes visibility when relevant revisions change, writes shared uniforms, and submits the scene. The resize observer and explicit initialization or graphics changes handle canvas sizing. Major draw categories include:

- polar caps and ocean;
- visible terrain chunks at one of four LODs;
- rivers/canals and direct dirt roads;
- dotted logical links whose physical road was suppressed;
- chunk-filtered trees, buildings, and road furniture;
- borders and optional diagnostic graph lines;
- province-center and sea-network markers, with visibility based on map zoom;
- army models and shared counters/health markers;
- country labels;
- night city lights and procedural rain.

WGSL programs live in focused modules under `src/shaders`. Pipeline construction is centralized in `renderer-pipelines.ts`, and frame attachment creation is isolated in `renderer-frame.ts`.

## Terrain and materials

Terrain uses generated height, categorical surface, signed normal, packed navigation, coast/bank, and baked sRGB albedo textures. Close views retain material/relief detail; regional views use the precomputed terrain albedo/mips. Albedo alpha carries baked prop contact occlusion.

Four skirted terrain-grid resolutions reduce geometry with distance. Chunk visibility supplies GPU indirection records rather than issuing the whole world. Water uses separate LOD meshes and generated bank fields for coast/river transitions.

## Props and infrastructure

The [scenery catalog](../../unit-art/scene/catalog.ts) defines regional structures, vegetation and rocks. The [mesh builders](../../src/rendering/scenery/) use these dimensions for each level of detail. Lamps, barriers and signs are distinct furniture layers.

Each map keeps the verified campaign package at its root. The optional `hydrology/` manifest supplies the corresponding render scene. Run `npm run build:world -- --water-presentation` or `npm run build:europe -- --water-presentation` to rebuild that scene against an existing map. The scene must match the campaign ID, version and seed. Two additional buffers serve both renderers.

- `sites.f32` stores potential facility plots. `CampaignDistricts` activates only those present in the filtered projection and masks displaced scenery. The previous tier continues operating during upgrades.
- `channels.f32` stores six floats per navigable river station. They give X, Z, water elevation, the left and right bank distances and a start-of-edge flag. `RiverChannels` uses these to position ships and ramps above the carved bed. The simulation owns routes and timing.

Use `npm run check:harbor-clearance` and `npm run check:flight-clearance` after changing the footprint, terrain or placement code. The [campaign QA guide](../../scripts/qa/campaign/README.md) includes the map comparison command.

Generated instance records are spatially chunked. Camera changes rebuild compact visible-index buffers; unchanged views reuse cached GPU buffers/draw lists. Quality presets cap trees/buildings and alter prop/terrain distances. Roads and waterways use indexed generated meshes and one packed navigation texture.

## Politics and labels

Map modes are `political`, `diplomacy`, `clear`, and `balanced`. A political cache maps province pixels to country colors and tracks incident borders. Authoritative ownership changes patch only affected province regions.

Country labels use their own canvas-backed atlas preparation and a WebGPU instanced draw. Topology/layout chooses the largest connected owned region and valid land positions, while projection/color modules keep responsibilities separated. Label visibility is cached and disabled with political overlays/debug views as appropriate.

## Armies and resources

The province card displays daily funds, manpower, and one resource using the server's production projection.

Army presentation uploads bounded instance buffers for models, map counters, and route geometry. A homogeneous army uses up to four models. A mixed army reserves a slot for each unit family before distributing extras. Selected armies keep their own markers and routes. A delayed army holds its position and its own marker shows a clock.

Fog draws full-vision areas at their normal brightness, contacts through a muted tint, and undiscovered areas darker. The projection independently controls which armies and composition can be rendered. Selected artillery shows its current range and a dotted range at its destination. Active ranged targets use the same red link for artillery and battleships.

The presenter assigns visible formation slots. The 16-float motion record, separate design index and 12-float support record must stay aligned. See `actor-support.ts` for the shader layout and `visible-actor.ts` for the CPU sampler used by effects, picking, the follow camera and Canvas. A cargo attachment inherits its carrier’s trajectory and contributes no extra unit to the counter.

`ModelStream` starts with locally generated distant geometry and requests detailed GLBs for visible designs. The [model workshop](../../unit-art/collection/README.md) covers regeneration, the joint and material conventions, portraits, overhead sprites and their bounds. The dossier uses its own on-demand turntable and can fall back to a still portrait.

## Picking and interaction

Camera screen rays and terrain/province sampling drive hover and selection. Hover work is revision-gated so it reruns only after pointer/camera changes. The renderer exposes callbacks for hover, province selection, raw map clicks, diplomacy presentation, frame stats, and time-of-day changes.

Camera behavior includes wrapped horizontal pan, bounded vertical pan, cursor-anchored wheel zoom, mouse orbit/tilt, touch pan/pinch, and keyboard movement. Minimum altitude accounts for generated maximum terrain height.

## Graphics presets

Backing scale is absolute relative to CSS pixels—not multiplied by device pixel ratio—and is clamped to `0.5..1.5`.

| Preset | Render scale | Prop distance | Trees | Buildings | Furniture | Terrain LOD | Rain | Shader detail |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| Low | 0.75 | 0.45 | 9,000 | 6,000 | Off | 0.85 | 0.35 | 0.12 |
| Medium | 1.0 | 0.70 | 22,000 | 14,000 | Off | 0.82 | 0.60 | 0.40 |
| High | 1.0 | 0.85 | 40,000 | 26,000 | On | 0.92 | 0.85 | 0.60 |
| Ultra | 1.35 | 1.15 | 120,000 | 90,000 | On | 1.10 | 1.0 | 1.0 |

Changing quality updates render scale, budgets, distances, furniture, rain count, and shader detail. WebGPU adapter selection happens at launch. Frame pacing uses a separate 30 FPS, 60 FPS, or uncapped setting. At most two WebGPU frames can wait for completion. Motion and effects preferences control camera movement, ambient animation and cosmetic particles while preserving orders and the simulation clock.

## Diagnostics and performance

The inspector exposes beauty, elevation, terrain class, province ID, normal, slope, river corridor, land/coast, road footprint, and navigation composite views. Lazy connection and waterway-network line buffers load only when requested.

`PerformanceMonitor` records frame interval, main-thread phases, workload counts, and optional GPU timestamp samples. The automation API is exposed as `window.__ironfrontsRenderer` on debug-enabled campaign pages and the standalone benchmark page.

`npm run visual-check` captures deterministic showcase/debug views and writes `artifacts/visual-report.json`. `npm run performance-check` measures overview, urban, weather, movement, zoom, and layer-ablation scenarios and writes JSON/Markdown reports. See [Development and QA](../development.md).

## Resource lifecycle

`start` attaches runtime input and begins frame scheduling. `stop` cancels it. A hidden tab cancels its pending frame, and showing it schedules one fresh frame. `dispose` stops rendering, aborts interactions, and releases owned resources. Non-bfcache navigation invokes disposal.

Device loss releases the GPU resources. The active renderer switches to Canvas 2D and keeps the campaign session and UI live.
