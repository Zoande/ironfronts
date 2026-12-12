# Terrain and tree materials

The renderer resizes them to a common 512×512 GPU texture array and uses mirrored world-space tiling and macro variation.

Stable layer order:

1. `grassland.png`
2. `dry-earth.png`
3. `desert-sand.png`
4. `forest-floor.png`
5. `exposed-rock.png`
6. `tundra-snow.png`
7. `urban-ground.png`
8. `shoreline.png`

Replacement art should remain square, top-down diffuse albedo with neutral lighting. Source resolution may vary because the runtime normalizes every layer.

## Tree prop materials

Trees use three small diffuse textures:

- `tree-leaves-light.png`
- `tree-leaves-dark.png`
- `tree-bark.png`

These are deliberately small because trees occupy little screen space. Keep them seamless, neutral-lit, and free of baked directional shadows; runtime mipmaps should handle distant views.

## Campaign layers

Run `node scripts/art/build-landscape-materials.mjs` to recreate the three
original 512² campaign maps. The GPU array uses unorm for these data channels
and the display-referred palette. Layers 8, 9 and 10 (zero-based) contain
cropland, cloud/rock noise and the two wave slopes plus crest mask. Layers
11–13 carry the three tree materials. The world albedo remains sRGB.
