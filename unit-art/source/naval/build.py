"""Run with Blender 4.3: blender -b -P unit-art/source/naval/build.py -- transport."""
import importlib
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

SOURCE = Path(__file__).resolve().parent
REPO = SOURCE.parents[2]
sys.dont_write_bytecode=True
sys.path.insert(0,str(SOURCE))
from shipyard import Ship


def make_mesh(ship, name):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(ship.points,[],ship.faces)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    uv=mesh.uv_layers.new(name="Land atlas")
    for face,tile in zip(mesh.polygons,ship.tiles):
        axes=sorted(range(3),key=lambda j:abs(face.normal[j]))[:2]
        for i in face.loop_indices:
            p=mesh.vertices[mesh.loops[i].vertex_index].co
            u,v=[.5+.425*math.tanh(.57*(p[k]-face.center[k])) for k in axes]
            uv.data[i].uv=((tile%4+u)/4,(tile//4+v)/4)
    for bone,indices in ship.groups.items():
        obj.vertex_groups.new(name=bone).add(indices,1,"REPLACE")
    return obj


def rig_model(ship, obj, name):
    arm=bpy.data.armatures.new(name+" joints")
    rig=bpy.data.objects.new(name+" rig",arm)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active=rig
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for name,(position,parent) in ship.bones.items():
        bone=arm.edit_bones.new(name)
        bone.head=position
        bone.tail=Vector(position)+Vector((0,.25,0))
        if parent:
            bone.parent=arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.parent=rig
    obj.modifiers.new("Underway motion","ARMATURE").object=rig
    return rig


def animate(rig):
    scene=bpy.context.scene
    scene.render.fps=30
    rig.animation_data_create()
    lengths={"Idle":90,"Walk":90,"Reverse":90,"Fire":72,"Reload":60,"Deploy":45,"Death":60,"Run":60}
    for clip,frames in lengths.items():
        action=bpy.data.actions.new(clip)
        action.use_fake_user=True
        rig.animation_data.action=action
        for f in range(0,frames+1,3):
            p=f/frames
            wave=math.tau*p
            for b in rig.pose.bones:
                b.rotation_mode="XYZ"
                b.rotation_euler=(0,0,0)
                b.location=(0,0,0)
                if b.name=="Hull":
                    if clip=="Death":
                        b.rotation_euler.y=.66*p*p
                        b.location.z=-3.6*p*p
                    else:
                        # Slight engine trim supplements the water-surface motion in the shader.
                        b.rotation_euler.x=.013*math.sin(wave) if clip in ("Walk","Run","Reverse") else .003*math.sin(wave)
                    b.keyframe_insert("location",frame=f,group=b.name)
                elif b.name=="Screw":
                    b.rotation_euler.y=wave*{"Walk":2,"Run":3,"Reverse":-1}.get(clip,0)
                elif b.name=="Ensign":
                    b.rotation_euler.z=.18*math.sin(2*wave)+.07*math.sin(3*wave)
                    b.rotation_euler.x=.10*math.cos(2*wave)
                elif b.name.startswith("Gun") and clip=="Fire":
                    b.location.y=(.30 if b.bone.head_local.y<0 else -.30)*max(0,1-abs(p-.14)/.11)
                    b.keyframe_insert("location",frame=f,group=b.name)
                b.keyframe_insert("rotation_euler",frame=f,group=b.name)
        for curve in action.fcurves:
            for key in curve.keyframe_points:
                key.interpolation="LINEAR"
    rig.animation_data.action=bpy.data.actions["Idle"]
    scene.frame_start=0
    scene.frame_end=89
    scene.frame_set(0)


def master_material(mesh):
    mat=bpy.data.materials.new("Ironfronts painted steel and deck")
    mat.use_nodes=True
    image=bpy.data.images.load(str(REPO/"public/models/land/land-basecolor.png"))
    image.pack()
    sample=mat.node_tree.nodes.new("ShaderNodeTexImage")
    sample.image=image
    shader=mat.node_tree.nodes.get("Principled BSDF")
    mat.node_tree.links.new(sample.outputs["Color"],shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value=.79
    mesh.materials.append(mat)


def build(family):
    out=REPO/"unit-art/assets/naval"/family
    out.mkdir(parents=True,exist_ok=True)
    design=importlib.import_module(family)
    for lod in range(3):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        ship=Ship(lod)
        design.build(ship)
        obj=make_mesh(ship,f"{family} LOD {lod}")
        rig=rig_model(ship,obj,family)
        animate(rig)
        # Shared GPU textures are supplied by the game. Keep them out of the three downloads.
        bpy.ops.export_scene.gltf(filepath=str(out/f"{family}-lod{lod}.glb"),
            export_materials="NONE",export_texcoords=True,export_yup=True,export_all_influences=False,
            export_animation_mode="ACTIONS",export_force_sampling=True,export_frame_range=False)
        if lod==0:
            master_material(obj.data)
            bpy.context.preferences.filepaths.save_version=0
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active=obj
            rig.hide_set(True)
            for area in bpy.context.screen.areas:
                if area.type=="VIEW_3D":
                    area.spaces.active.region_3d.view_distance=38
                    area.spaces.active.overlay.show_overlays=False
                    area.spaces.active.shading.color_type="TEXTURE"
            bpy.ops.wm.save_as_mainfile(filepath=str(out/f"{family}.blend"),compress=True)
        obj.data.calc_loop_triangles()
        print(f"{family} LOD {lod}: {len(obj.data.loop_triangles)} triangles",flush=True)


for family in sys.argv[sys.argv.index("--")+1:]:
    build(family)
