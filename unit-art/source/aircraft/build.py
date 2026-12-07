"""Blender 4.3.2: blender -b --python-exit-code 1 -P unit-art/source/aircraft/build.py -- [family ...]"""
from pathlib import Path
import math
import sys
import tempfile

import bpy
from mathutils import Vector

SOURCE=Path(__file__).resolve().parent
REPO=SOURCE.parents[2]
sys.dont_write_bytecode=True
sys.path.insert(0,str(SOURCE))
from designs import DESIGNS
from model import assemble
from motion import animate


def preview_material(atlas):
    material=bpy.data.materials.new("Ironfronts painted aircraft")
    material.use_nodes=True
    nodes=material.node_tree.nodes
    surface=nodes.get("Principled BSDF")
    surface.inputs["Metallic"].default_value=.16
    surface.inputs["Roughness"].default_value=.55
    image=bpy.data.images.load(str(atlas))
    image.pack()
    sample=nodes.new("ShaderNodeTexImage")
    sample.image=image
    material.node_tree.links.new(sample.outputs["Color"],surface.inputs["Base Color"])
    return material


def build_mesh(shape,name,material):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(shape.vertices,[],shape.faces)
    mesh.update()
    assert not mesh.validate(),f"Invalid faces in {name}"
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    uv=mesh.uv_layers.new(name="Shared land atlas")
    for face,tile,smooth in zip(mesh.polygons,shape.tiles,shape.smooth,strict=True):
        face.use_smooth=smooth
        axes=sorted(range(3),key=lambda j:abs(face.normal[j]))[:2]
        for li in face.loop_indices:
            p=mesh.vertices[mesh.loops[li].vertex_index].co
            u,v=[.50+.41*math.tanh(.95*(p[k]-face.center[k])) for k in axes]
            uv.data[li].uv=((tile%4+u)/4,(tile//4+v)/4)
    for bone,indices in shape.weights.items():
        obj.vertex_groups.new(name=bone).add(indices,1,"REPLACE")
    mesh.materials.append(material)
    return obj


def add_rig(shape,obj,name):
    data=bpy.data.armatures.new("Flight rig")
    rig=bpy.data.objects.new("Aircraft rig",data)
    bpy.context.collection.objects.link(rig)
    rig.select_set(True)
    bpy.context.view_layer.objects.active=rig
    bpy.ops.object.mode_set(mode="EDIT")
    for key,pivot in shape.pivots.items():
        bone=data.edit_bones.new(key)
        bone.head=pivot
        bone.tail=Vector(pivot)+shape.axes.get(key,Vector((0,1,0)))*.25
        if key!="Airframe":
            bone.parent=data.edit_bones["Airframe"]
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.parent=rig
    obj.modifiers.new("Rigid propeller skin","ARMATURE").object=rig
    animate(rig,name)
    return rig


def build_family(name,atlas):
    out=REPO/"unit-art/assets/aircraft"/name
    out.mkdir(parents=True,exist_ok=True)
    for lod in range(3):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        shape=assemble(name,DESIGNS[name],lod)
        obj=build_mesh(shape,f"{name} LOD {lod}",preview_material(atlas))
        rig=add_rig(shape,obj,name)
        obj.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(out/f"{name}-lod{lod}.glb"),use_selection=True,
            export_yup=True,export_animations=True,export_animation_mode="ACTIONS",
            export_force_sampling=True,export_frame_range=True)
        if lod==0:
            bpy.ops.object.select_all(action="DESELECT")
            obj.select_set(True)
            bpy.context.view_layer.objects.active=obj
            rig.hide_set(True)
            for area in bpy.context.screen.areas:
                if area.type=="VIEW_3D":
                    space=area.spaces.active
                    space.region_3d.view_distance=DESIGNS[name]["span"]*1.35
                    space.region_3d.view_rotation=Vector((-1,1.5,-1.05)).to_track_quat("-Z","Y")
                    space.overlay.show_overlays=False
                    space.shading.color_type="TEXTURE"
            bpy.context.preferences.filepaths.save_version=0
            bpy.ops.wm.save_as_mainfile(filepath=str(out/f"{name}.blend"),compress=True)
        obj.data.calc_loop_triangles()
        print(f"{name} LOD {lod}: {len(obj.data.loop_triangles)} triangles",flush=True)


def main():
    families=sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else list(DESIGNS)
    with tempfile.TemporaryDirectory() as temp:
        atlas=Path(temp)/"shared-land-preview.png"
        image=bpy.data.images.load(str(REPO/"public/models/land/land-basecolor.png"))
        image.scale(256,256)
        image.filepath_raw=str(atlas)
        image.file_format="PNG"
        image.save()
        for family in families:
            build_family(family,atlas)


if __name__=="__main__":
    main()
