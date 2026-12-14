# Campaign materials

`node scripts/art/build-landscape-materials.mjs` generates the seamless 512²
data maps. The renderer uses these in a single unorm texture array with
mipmaps. A slope of zero is encoded as 0.5. Generated relief uses RG for
the normal in surface space, B for local value and crevice shading. The
direction and strength of the light come from the campaign clock.

| Layer | Source | Channels |
| --- | --- | --- |
| 0 | sward | Relief of clustered strokes and thatch |
| 1 | scree | Gravel, road grit and sand relief |
| 2–4 | tree-leaves-light, tree-leaves-dark, tree-bark | Diffuse colours |
| 5 | field-divisions | Hedge coverage, row direction and crop group |
| 6 | setts | Staggered split stone relief |
| 7 | strata | Two scales of broken rock relief |
| 8 | cropland | Surveyed field colours, matching layer 5 |
| 9 | weathering | Two cloud bands and erosion mask |
| 10 | wind-waves | Two slopes and crest height |
| 11 | whitewater | Foam, spray and focused light |
| 12 | alpine | Two slopes and the eroded elevation for rock, snow and the mountain mesh |
| 13 | generated at startup in `scenery/foliage.ts` | Leaf light, hue, wood and alpha coverage |
| 14 | meadow in the same generator | Blade light, hue, seed or flower and alpha coverage |

Keep `grassland`, `dry-earth`, `desert-sand`, `forest-floor`, `exposed-rock`,
`tundra-snow`, `urban-ground` and `shoreline` for the map compiler. They are
the eight diffuse source materials in `scripts/world/terrain-precompute.mjs`.
The game reads their baked composite in sRGB and no longer downloads these
source images during a match.
