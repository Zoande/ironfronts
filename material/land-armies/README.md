# Campaign unit models

The editable Blender masters live under `unit-art/assets`. Land and naval families use the same runtime files at every graphics preset. Low uses the middle or far mesh. The client bakes one animation palette per family and reuses it across LODs.

Run `npm run build:land-models` with Blender on PATH, or set `BLENDER_PATH`. To rebuild one family, use `npm run build:land-models -- infantry`. Game-ready meshes, material atlases and family metadata are written to `public/models/land/`. Infantry combat and placement clips are authored against the reviewed motion rigs. Vehicle and naval body geometry comes from the exports under `unit-art/assets`.
