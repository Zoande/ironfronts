# World Generator

The world generator is a deterministic offline compiler. It combines source textures with either the pinned Mapmaker material for the active campaigns or the original `material/` data for legacy fixtures. The campaign server and both browser renderers consume the resulting package. [Mapmaker campaign packages](mapmaker-packages.md)

The generator does not run inside either service and does not mutate `material/`.

The generated campaigns include the authored water presentation in their main package. Legacy builds include a separate `hydrology/` scene so the original campaign identity stays compatible with existing saves.

## Run it

```sh
npm run build:maps
```

To regenerate only the water scene for an existing legacy package, use `node scripts/build/build-world.mjs --water-presentation` or `node scripts/build/build-europe.mjs --water-presentation`.

Current fixed configuration in `scripts/world/config.mjs`:

| Setting | Value |
|---|---:|
| World at War | 13,562 × 7,000 world units, 3,303 provinces, horizontal wrapping |
| Europe at War | 5,935 × 3,950 world units, 634 provinces, bounded map |
| Province/navigation raster width | 4,096 |
| Province/navigation raster height | proportional to world aspect |
| Terrain-field width | 2,048 |
| Terrain-field height | proportional to world aspect |
| Deterministic seed | `19482` generated, `0x49f2a631` legacy |
| Manifest version | 13 |
| Generation report version | `world-generation-v13` |

`.mapmaker`, `public/world`, `public/europe`, `artifacts`, and `data` are ignored outputs. The public production build generates both active maps before frontend compilation.

## Inputs

The compiler reads these JSON inputs from the selected Mapmaker export or legacy `material/` directory:

- decoded province polygons, including detached components;
- province metadata, centers, terrain, visual biomes, population, and urban/coastal flags;
- countries and initial ownership;
- logical border/coast segments and province adjacency;
- exact movement connection segments and network nodes;
- explicit terrain marker positions;
- map ID/version metadata.

The source dataset uses game coordinates with origin at top-left, positive X right, and positive Y down. World at War wraps horizontally.

Terrain albedo baking also reads source material textures from `public/textures`.

## Pipeline

`scripts/build/build-world.mjs` is the orchestrator. The major stages are ordered because later outputs depend on frozen earlier fields.

### 1. Source validation and province rasterization

The compiler loads source files in parallel, validates the campaign’s geometry and metadata province counts, rasterizes every polygon component to the high-resolution province-ID field, and calculates per-province area. Province IDs use `0` for water/void and encode land province `id + 1`.

Initial ownership, label data, adjacency, and a deterministic political palette are constructed. Every province must have a nonzero initial owner.

### 2. Base terrain fields

Metadata is mapped to terrain and visual-biome codes. The compiler creates land, relief, terrain, biome, and province fields at terrain resolution. Continuous topography uses deterministic noise, broad regional envelopes, terrain-class limits, coastline distance, authored markers, and route conditioning.

### 3. River topology and final topography

An initial movement-waterway pass distinguishes authored movement rivers/canals from visual-only channels. Narrow visual channels are expanded for strategy-map readability. River-overlay cells are promoted into the terrain topology before topography is regenerated so channels remain intact.

The final terrain is then shallowly carved around movement and visual rivers. A topology-preserving signed-distance bank field supplies coverage and coast/river proximity without blurring narrow channels shut.

### 4. Roads and infrastructure

`buildInfrastructure` creates one direct logical route for land-connected province pairs, adapts it to frozen terrain, builds city plans, audits the full physical width, suppresses water-crossing or illegal crossing geometry, and produces meshes/raster/furniture.

- Road width: 1.2 world units.
- Grade target/warning threshold: 24% plus audit tolerance.
- Excessive grade is reported but not hidden.
- A route crossing static water or another incompatible road is visually suppressed.
- Logical connectivity remains, represented by dotted hidden-connection geometry.

Terrain-adapted road routes are cached under `artifacts/road-cache/`. The cache key includes routing version, routes, final heights, and land field. Unreadable/stale cache entries are ignored or naturally invalidated.

### 5. Terrain-aware waterways

The hydrology scene classifies narrow flanks of coastal inlets and lowland lakes as open water. Upland channels and small enclosed water gaps that touch them share the local terrain elevation. A shared elevation field gives lowland outlets a gradual approach to the receiving water level. Steep reaches follow local relief within a shallow bed, and the bank pass limits how much terrain it can excavate. Both authored and inferred river meshes sample the same field.

The renderer uses a finer terrain grid in nearby shoreline and river chunks. Solid banks extend below the waterline, and river and open water share a material that blends flow ripples and depth shading at mouths. The compiler records outlet counts, closed components, maximum grades and bed cuts in `hydrology/world-generation-report.json`.

### 6. Props and cities

Deterministic per-province RNG places forest/plain trees and city buildings while respecting province topology, road/water clearance, and full building footprints at coastlines. City plans also emit lamps, barriers, and signs.

Trees/buildings/furniture are packed into 32 × 16 spatial chunks. Tree families and building archetypes receive grouped ranges so the renderer can cull and batch by chunk/category/LOD.

### 7. Precomputed presentation fields

The generator computes:

- signed terrain normals;
- packed road/water navigation channels;
- baked sRGB terrain albedo with mip chain;
- prop contact occlusion in albedo alpha;
- chunked terrain/border/prop/infrastructure ranges;
- terrain-following border segments;
- country label metrics.

### 8. Manifest/report and promotion

The generator stages active campaign artifacts under `.mapmaker/campaigns` and legacy artifacts under `public`. It validates required nonempty files and the selected campaign’s manifest count before promotion.

Promotion is recoverable:

1. Remove an obsolete `.world-previous`.
2. Rename current `public/world` to `.world-previous` if present.
3. Rename staging to `public/world`.
4. Restore the previous package if promotion fails before a new final exists.
5. Remove the backup after success.

Europe uses the same promotion process with the `.europe-previous` backup. The generator restores an interrupted promotion’s previous package if the final directory is missing.

## Module layout

| Module area | Responsibility |
|---|---|
| `world/source-data.mjs`, `raster.mjs` | Input JSON and raster primitives |
| `world/topography*.mjs`, `noise.mjs` | Elevation, regional envelopes, deterministic noise |
| `world/waterways*.mjs`, `visual-*.mjs` | Movement/visual river selection, masks, surfaces, smoothing |
| `world/river-*-terrain.mjs`, `water-fields.mjs` | Terrain integration, carving, signed bank fields |
| `world/terrain-precompute.mjs` | Normals, navigation texture, baked albedo/mips/AO |
| `world/instances.mjs` | Deterministic props and coastal footprint validation |
| `world/chunk-packing.mjs` | Spatial/group ranges and line packing |
| `infrastructure/province-routes.mjs` | Direct province route assembly |
| `infrastructure/road-routing.mjs` | Terrain adaptation/draping |
| `infrastructure/route-audit.mjs` | Water/grade physical-width audit |
| `infrastructure/route-cache.mjs` | Content-addressed road cache |
| `infrastructure/city-plans.mjs` | City layout planning |
| `infrastructure/meshes.mjs`, `outputs.mjs` | Road meshes, navigation raster, furniture |

## Determinism

The fixed seed and deterministic ID/tie ordering make identical inputs/configuration produce the same logical package. Content-addressed road caching is an optimization, not another source of truth.

Potential sources of changed output include source material, textures used during albedo baking, compiler code/constants, Node/runtime behavior affecting numeric operations, or manifest/report version changes. Treat a regenerated package as a new immutable deployment unit.

## Validation and diagnosis

After generation:

- inspect `public/world/world-generation-report.json` for height/slope repairs, bank coverage, waterways, hidden roads, grade warnings, and rejected coastal buildings;
- ensure `world.json` counts and showcase points are plausible;
- start all runtime components and use `npm run visual-check` for rendered validation;
- use inspector debug views for province IDs, slope, river corridors, road footprint, and navigation channels;
- use `npm run performance-check` after geometry/count/material changes.

Game servers hash the manifest and identified gameplay files, including canonical road data when present. Keep the package together when deploying or rolling back. [Artifact identity](artifacts.md#consumer-behavior)

See [Generated artifacts](artifacts.md) for the package contract.
