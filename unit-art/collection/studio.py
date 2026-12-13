"""Assemble editable Blender lineups from actual campaign exports.

blender --background --factory-startup --python-exit-code 1 \
    --python unit-art/collection/studio.py -- armored-car --render
"""
import argparse
import gzip
import json
from pathlib import Path
import shutil
import struct
import sys
import bpy
from mathutils import Vector

parser = argparse.ArgumentParser()
parser.add_argument("family")
parser.add_argument("--source", type=Path, default=Path("public/models/campaign"))
parser.add_argument("--output", type=Path, default=Path("artifacts/collection"))
parser.add_argument("--render", action="store_true")
parser.add_argument("--jpeg", action="store_true")
parser.add_argument("--width", type=int, default=1800)
parser.add_argument("--samples", type=int, default=32)
parser.add_argument("--level", type=int)
parser.add_argument("--pose", type=int, default=0, choices=[0, 1, 2])
args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
args.output = args.output.resolve()
args.output.mkdir(exist_ok=True, parents=True)
folder = args.output / "editable"
folder.mkdir(exist_ok=True)
for atlas in ("enamel", "finish", "grain"):
    shutil.copyfile(args.source / (atlas + ".png"), folder / (atlas + ".png"))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
sea = args.family in ("transport", "battleship", "destroyer", "cruiser", "submarine")
person = args.family in ("infantry", "militia")
flyer = not args.family.startswith("packed-") and args.family.endswith(("bomber", "fighter"))
eye = Vector((1, -.363 if sea else -.684, .292 if sea else .638))
if person:
    eye = Vector((.64, -1, .224))
if flyer:
    eye = Vector((.87, -1, .891))
eye.normalize()
up = Vector((0, 0, 1))
right = up.cross(eye).normalized()
back = -eye.xy.to_3d().normalized()
rot = (-eye).to_track_quat("-Z", "Y")
vertical = rot @ Vector((0, 1, 0))
models = []
for tier in range(1, 9):
    if args.level and tier != args.level:
        continue
    design = args.family + ("-l" + str(tier) if tier > 1 else "")
    source = args.source / (design + ".glb.gz")
    if not source.exists():
        continue
    data = gzip.decompress(source.read_bytes())
    doc = json.loads(data[20:20 + struct.unpack_from("<I", data, 12)[0]])
    glb = folder / (design + ".glb")
    glb.write_bytes(data)
    before = set(scene.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb), bone_heuristic="BLENDER")
    objects = set(scene.objects) - before
    group = bpy.data.collections.new(design)
    scene.collection.children.link(group)
    body = None
    for obj in objects:
        if obj.type == "MESH" and "LOD" in obj.name:
            hidden = "LOD " + str(args.pose) not in obj.name
            obj.hide_render = hidden
            obj.hide_set(hidden)
            if not hidden:
                body = obj
        if obj.type == "ARMATURE":
            obj.show_in_front = False
            obj.data.display_type = "STICK"
        if obj.name.startswith("Icosphere"):
            continue
        if obj.name not in group.objects:
            group.objects.link(obj)
        for link in list(obj.users_collection):
            if link != group:
                link.objects.unlink(obj)
    assert body is not None, design
    root = bpy.data.objects.new(design + " position", None)
    root.empty_display_size = .35
    root["campaign_design"] = design
    group.objects.link(root)
    for obj in objects:
        if not obj.parent and not obj.name.startswith("Icosphere"):
            obj.parent = root
    for name, point in doc["extras"]["sockets"].items():
        marker = bpy.data.objects.new(design + " · " + name, None)
        marker.parent = root
        marker.empty_display_size = .15
        marker.empty_display_type = "SPHERE"
        marker.location = Vector((point[0], -point[2], point[1]))
        group.objects.link(marker)
    bpy.context.view_layer.update()
    points = [body.matrix_world @ v.co for v in body.data.vertices if not sea or v.co.z > -.01]
    def extent(axis):
        values = [axis.dot(p) for p in points]
        return max(values) - min(values), (max(values) + min(values)) / 2
    models.append((root, *extent(right), *extent(vertical)))
if not models:
    raise ValueError("No designs found for " + args.family)
count = len(models)
columns = (1 if count <= 5 else 2) if sea else (4 if count > 6 else min(3, count))
if person:
    columns = min(4, count)
rows = (count + columns - 1) // columns
row_sizes = [columns] * rows
row_sizes[-1] -= sum(row_sizes) - count
span = max(m[1] for m in models)
line = max(m[3] for m in models) * (1.147 if sea else 1.235)
padding = span * (.061 if sea else .148)
groups = []
for n in row_sizes:
    row = models[len(groups) * columns:len(groups) * columns + n]
    groups.append((row, sum(m[1] for m in row) + padding * (n - 1)))
width = max(g[1] for g in groups) + padding * 1.92
height = line * (len(groups) + .106)
for row_index, (row, length) in enumerate(groups):
    v = ((len(groups) - 1) * .5 - row_index) * line
    start = -length * .5
    for root, w, cx, _, cy in row:
        root.location = right * (start + w / 2 - cx) + back * ((v - cy) / vertical.dot(back))
        start += w + padding
scene.frame_set(0)
bpy.ops.mesh.primitive_plane_add(size=width * 24)
floor = bpy.context.object
floor.name = "Studio ground"
floor.location.z = .014 if sea else -.011
paper = bpy.data.materials.new(name="Oat paper")
paper.use_nodes = True
bsdf = paper.node_tree.nodes.get("Principled BSDF")
bsdf.inputs["Base Color"].default_value = (.788, .645, .471, 1)
bsdf.inputs["Roughness"].default_value = .95
floor.data.materials.append(paper)
studio = bpy.data.worlds.new("Skylight")
studio.use_nodes = True
studio.node_tree.nodes.get("Background").inputs[0].default_value = (.773, .866, 1, 1)
studio.node_tree.nodes.get("Background").inputs[1].default_value = .79
scene.world = studio
def sun(name, incoming, power, color, angle):
    bpy.ops.object.light_add(type="SUN", location=Vector(incoming) * 10)
    light = bpy.context.object
    light.name = name
    light.data.energy = power
    light.data.angle = angle
    light.data.color = color
    light.rotation_euler = (-Vector(incoming)).to_track_quat("-Z", "Y").to_euler()
sun("Sun", (.28, -.895, 1.28), 3.22, (1, .875, .715), .234)
sun("Sky rim", (-.41, .81, .592), 1.43, (.73, .861, 1), .58)
bpy.ops.object.camera_add(location=eye * (width + height) * 3)
cam = bpy.context.object
cam.name = "Inspection"
cam.rotation_euler = rot.to_euler()
cam.data.type = "ORTHO"
cam.data.clip_end = (width + height) * 10
cam.data.ortho_scale = max(width, height)
scene.camera = cam
scene.render.engine = "CYCLES"
scene.cycles.samples = args.samples
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 3
scene.cycles.diffuse_bounces = 1
scene.cycles.glossy_bounces = 2
scene.render.resolution_x = args.width
scene.render.resolution_y = round(args.width * height / width)
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG" if args.jpeg else "PNG"
scene.render.image_settings.quality = 94
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = .39
name = args.family + ("-" + str(args.level) if args.level else "")
scene.render.filepath = str(args.output / (name + (".jpg" if args.jpeg else ".png")))
bpy.ops.object.select_all(action="DESELECT")
bpy.ops.file.pack_all()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(args.output / (name + ".blend")), compress=True)
if args.render:
    bpy.ops.render.render(write_still=True)
