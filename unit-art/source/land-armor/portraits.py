"""Render matched studio portraits from the four editable masters."""
import bpy,sys
from mathutils import Vector
from pathlib import Path
src=Path(__file__).resolve().parent
assets=src.parents[1]/'assets/land-armor'
families=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
for name in families or ['artillery','light-tank','medium-tank','heavy-tank']:
    bpy.ops.wm.open_mainfile(filepath=str(assets/name/(name+'.blend')))
    s=bpy.context.scene
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.013))
    m=bpy.data.materials.new('Studio');m.diffuse_color=(.36,.37,.31,1);bpy.context.object.data.materials.append(m)
    center=Vector((0,-.05, .86 if name=='artillery' else {'light-tank':.86,'medium-tank':1.06,'heavy-tank':1.22}[name]))
    def aim(o):o.rotation_euler=(center-o.location).to_track_quat('-Z','Y').to_euler()
    for pos,power,size,col in [((-4,-5,7),1100,5,(1,.89,.73)),((5,-2,5),650,5,(.84,.93,1)),((2,4,6),900,4,(1,.94,.83))]:
        bpy.ops.object.light_add(type='AREA',location=pos);o=bpy.context.object;o.data.energy=power;o.data.shape='DISK';o.data.size=size;o.data.color=col;aim(o)
    bpy.ops.object.camera_add(location=(5.4,-5.7,4.35));s.camera=bpy.context.object;aim(s.camera);s.camera.data.type='ORTHO'
    body=next(o for o in s.objects if o.type=='MESH' and o.name.startswith(name+' LOD'))
    rotation=Vector((-5.4,5.7,-3.6)).to_track_quat('-Z','Y')
    cam_right=rotation @ Vector((1,0,0));cam_up=rotation @ Vector((0,1,0))
    coords=[body.matrix_world @ v.co for v in body.data.vertices]
    def midpoint(axis):
        values=[p.dot(axis) for p in coords]
        return (max(values)+min(values))*.5
    target=cam_right*midpoint(cam_right)+cam_up*midpoint(cam_up)
    s.camera.location=target+rotation @ Vector((0,0,10));s.camera.rotation_euler=rotation.to_euler()
    s.camera.data.ortho_scale=7.05
    s.world=bpy.data.worlds.new('Studio daylight');s.world.color=(.32,)*3
    s.render.engine='CYCLES';s.cycles.samples=20;s.cycles.use_denoising=False;s.render.resolution_x=760;s.render.resolution_y=480;s.render.resolution_percentage=100
    s.render.filepath=str(assets/name/'portrait.png');bpy.ops.render.render(write_still=True)
