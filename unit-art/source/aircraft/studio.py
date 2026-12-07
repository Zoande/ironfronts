"""Render the Blender masters against transparency for the comparison sheet."""
import sys
from pathlib import Path
import bpy
from mathutils import Vector

source=Path(__file__).resolve().parent
repo=source.parents[2]
sys.dont_write_bytecode=True
sys.path.insert(0,str(source))
from designs import DESIGNS


def aim(obj,target):
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat("-Z","Y").to_euler()


def setup(scene,span):
    scene.world=bpy.data.worlds.new("Overcast studio")
    scene.world.use_nodes=True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value=(.72,.79,.87,1)
    scene.world.node_tree.nodes["Background"].inputs[1].default_value=.60
    for name,pos,power,size,color in [
        ("Window",(-.63,-.83,1.08),37,.82,(1,.94,.84)),
        ("Fill",(.90,-.29,.62),14,1.0,(.78,.87,1)),
        ("Rim",(.18,.84,1),42,.60,(1,.95,.81))]:
        lamp=bpy.data.lights.new(name,"AREA")
        lamp.energy=power*span*span
        lamp.shape="DISK"
        lamp.size=size*span
        lamp.color=color
        obj=bpy.data.objects.new(name,lamp)
        scene.collection.objects.link(obj)
        obj.location=Vector(pos)*span
        aim(obj,(0,0,0))
    cam=bpy.data.objects.new("Inspection camera",bpy.data.cameras.new("Orthographic"))
    scene.collection.objects.link(cam)
    cam.data.type="ORTHO"
    scene.camera=cam
    scene.render.engine="CYCLES"
    scene.cycles.samples=32
    scene.cycles.use_denoising=False
    scene.render.film_transparent=True
    scene.render.image_settings.file_format="PNG"
    scene.render.resolution_x=740
    scene.render.resolution_y=480
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform="AgX"
    return cam


def main():
    scratch=Path(sys.argv[sys.argv.index("--")+1])
    scratch.mkdir(parents=True,exist_ok=True)
    for name,d in DESIGNS.items():
        path=repo/f"unit-art/assets/aircraft/{name}/{name}.blend"
        bpy.ops.wm.open_mainfile(filepath=str(path))
        scene=bpy.context.scene
        cam=setup(scene,d["span"])
        for view,pos,scale in [("quarter",(.80,-1.23,.83),1.01),
                               ("plan",(0,-.0001,1.65),1.35)]:
            cam.location=Vector(pos)*d["span"]
            aim(cam,(0,0,0))
            if view=="plan":
                cam.rotation_euler=(0,0,3.141592653589793)
            cam.data.ortho_scale=d["span"]*scale*1.10
            scene.render.filepath=str(scratch/f"{name}-{view}.png")
            bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    main()
