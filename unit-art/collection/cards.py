"""Light and photograph the campaign meshes in Blender. Run via cards.mjs."""
from pathlib import Path
import gzip
import json
import shutil
import sys
import bmesh
import bpy
from mathutils import Vector

source = Path("public/models/campaign")
folder, output, size, samples = sys.argv[sys.argv.index("--") + 1:]
folder = Path(folder).resolve()
output = Path(output).resolve()
subjects = json.loads((folder / "subjects.json").read_text())
for name in ("enamel.png", "finish.png", "grain.png"):
    shutil.copyfile(source / name, folder / name)


def structure(spec):
    data = json.loads((folder / spec["file"]).read_text())
    w, h, d = data["size"]
    v = data["vertices"]
    keys = data["indices"]
    vertices = [(v[i]*w, -v[i+2]*d, v[i+1]*h) for i in range(0, len(v), 7)]
    faces = [keys[i:i+3] for i in range(0, len(keys), 3) if keys[i] != keys[i+1]]
    mesh = bpy.data.meshes.new(spec["id"])
    mesh.from_pydata(vertices, [], faces)
    obj = bpy.data.objects.new(spec["id"], mesh)
    bpy.context.scene.collection.objects.link(obj)
    for i, color in enumerate(data["palette"]):
        material = bpy.data.materials.new(name=str(i))
        material.diffuse_color = [(((color >> bit) & 255)/255)**2.2 for bit in (16,8,0)] + [1]
        material.metallic = .5 if i in (10,11,12,20) else 0
        material.roughness = .24 if i in (6,16,42) else .68
        mesh.materials.append(material)
    for p in mesh.polygons:
        p.material_index = int(v[7*p.vertices[0]+6]) & 63
    return obj


def miniature(spec):
    name = spec["id"]
    glb = folder / (name + ".glb")
    glb.write_bytes(gzip.decompress((source / (name + ".glb.gz")).read_bytes()))
    bpy.ops.import_scene.gltf(filepath=str(glb), bone_heuristic="BLENDER")
    subject = None
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            obj.hide_render = "LOD 0" not in obj.name
            if not obj.hide_render:
                subject = obj
    if subject is None:
        raise ValueError("No detail mesh " + name)
    return subject


def crop_base(body, level):
    # Trim foundations and submerged hulls in mesh space before lighting.
    mesh = bmesh.new()
    mesh.from_mesh(body.data)
    bmesh.ops.bisect_plane(mesh, geom=[*mesh.verts, *mesh.edges, *mesh.faces],
                           plane_co=(0,0,level), plane_no=(0,0,1), clear_inner=True)
    mesh.to_mesh(body.data)
    mesh.free()


def portrait(spec):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    family = spec["family"]
    facility = "file" in spec
    person = family in ("infantry","militia")
    ship = family in ("battleship","cruiser","destroyer","submarine","transport")
    air = not spec.get("packed") and family.endswith(("fighter","bomber"))
    model = structure(spec) if facility else miniature(spec)
    if facility or ship:
        crop_base(model, -.025 if facility else -.12)
    bpy.context.view_layer.update()

    # Front three-quarter studies keep the front plate and flank in frame.
    eye = Vector((1, -1.12, .68))
    if facility:
        eye = Vector((.72, -1, .779))
    if person:
        eye = Vector((.518, -1, .129))
    if ship:
        eye = Vector((1, -.98, .551))
    if air:
        eye = Vector((.761, -1, 1.544))
    eye.normalize()
    rotation = (-eye).to_track_quat("-Z","Y")
    right = rotation @ Vector((1,0,0))
    up = rotation @ Vector((0,1,0))
    coords = [model.matrix_world @ v.co for v in model.data.vertices]
    def extent(axis):
        values = [axis.dot(p) for p in coords]
        return min(values), max(values)
    l,r = extent(right)
    b,t = extent(up)
    if person:
        # Keep the face at portrait scale even when a radio aerial extends up.
        t = min(t, 1.895)
        b += (t-b)*.389
        l,r = -.41,.41
    width = max(r-l,t-b)*1.063
    center = right*((l+r)/2) + up*((b+t)/2)
    bpy.ops.object.camera_add(location=center + eye*width*4)
    cam = bpy.context.object
    cam.rotation_euler = rotation.to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = width
    cam.data.clip_end = width*10
    scene.camera = cam

    world = bpy.data.worlds.new("Softbox")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (.77,.844,1,1)
    bg.inputs[1].default_value = .658
    scene.world = world
    def sun(name, incoming, power, color, angle):
        bpy.ops.object.light_add(type="SUN",location=incoming*width)
        light=bpy.context.object
        light.name=name
        light.rotation_euler=(-incoming).to_track_quat("-Z","Y").to_euler()
        light.data.energy=power
        light.data.angle=angle
        light.data.color=color
    sun("Warm key",eye*.75-right*.79+Vector((0,0,.94)),3.41,(1,.84,.65),.23)
    sun("Horizon",right*.83+up*.659-eye*.9,2.88,(.59,.817,1),.403)
    sun("Edge",-right*1.03+up*.152-eye*.346,1.88,(1,.745,.43),.224)
    scene.render.engine="CYCLES"
    scene.render.film_transparent=True
    scene.cycles.samples=int(samples)
    scene.cycles.use_denoising=False
    scene.cycles.max_bounces=3
    scene.cycles.diffuse_bounces=1
    scene.cycles.glossy_bounces=2
    scene.render.resolution_x=int(size)
    scene.render.resolution_y=int(size)
    scene.render.resolution_percentage=100
    scene.render.image_settings.file_format="WEBP"
    scene.render.image_settings.color_mode="RGBA"
    scene.render.image_settings.quality=93
    scene.view_settings.view_transform="AgX"
    scene.view_settings.look="AgX - Medium High Contrast"
    scene.view_settings.exposure=.448
    scene.render.filepath=str(output / (spec["id"]+".webp"))
    bpy.ops.render.render(write_still=True)


for subject in subjects:
    portrait(subject)
