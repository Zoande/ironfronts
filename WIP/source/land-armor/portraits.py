"""Render matched studio portraits from the four editable masters."""
import bpy,sys
from mathutils import Vector
from pathlib import Path
src=Path(__file__).resolve().parent
assets=src.parents[1]/'assets/land-armor'
for name in ['artillery','light-tank','medium-tank','heavy-tank']:
    bpy.ops.wm.open_mainfile(filepath=str(assets/name/(name+'.blend')))
    s=bpy.context.scene
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.013))
    m=bpy.data.materials.new('Studio');m.diffuse_color=(.36,.37,.31,1);bpy.context.object.data.materials.append(m)
    center=Vector((0,-.05, .86 if name=='artillery' else {'light-tank':.86,'medium-tank':1.06,'heavy-tank':1.22}[name]))
    def aim(o):o.rotation_euler=(center-o.location).to_track_quat('-Z','Y').to_euler()
    for pos,power,size,col in [((-4,-5,7),1100,5,(1,.89,.73)),((5,-2,5),650,5,(.84,.93,1)),((2,4,6),900,4,(1,.94,.83))]:
        bpy.ops.object.light_add(type='AREA',location=pos);o=bpy.context.object;o.data.energy=power;o.data.shape='DISK';o.data.size=size;o.data.color=col;aim(o)
    bpy.ops.object.camera_add(location=(5.4,-5.7,4.35));s.camera=bpy.context.object;aim(s.camera);s.camera.data.type='ORTHO'
    s.camera.data.ortho_scale={'artillery':4.95,'light-tank':4.38,'medium-tank':5.75,'heavy-tank':6.96}[name]
    s.world=bpy.data.worlds.new('Studio daylight');s.world.color=(.32,)*3
    s.render.engine='CYCLES';s.cycles.samples=20;s.cycles.use_denoising=False;s.render.resolution_x=760;s.render.resolution_y=480;s.render.resolution_percentage=100
    s.render.filepath=str(assets/name/'portrait.png');bpy.ops.render.render(write_still=True)
