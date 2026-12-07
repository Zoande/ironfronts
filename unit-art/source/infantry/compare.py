import bpy,math
from pathlib import Path
from mathutils import Vector
w=(Path(__file__).resolve().parents[1] / 'infantry');src=(Path(__file__).resolve().parents[3] / 'public/models/land')
s=bpy.context.scene
for o in bpy.data.objects:
    if o.type=='MESH' and o.name!='Infantry • LOD0':o.hide_render=True
s.render.film_transparent=True
s.camera.location=(2,-4, .94+math.tan(.78)*math.sqrt(20));s.camera.rotation_euler=(Vector((0,0,.94))-s.camera.location).to_track_quat('-Z','Y').to_euler()
s.camera.data.ortho_scale=2.22
s.render.resolution_x=s.render.resolution_y=480;s.cycles.samples=16
def render(n):
    s.render.filepath=str(w/(n+'.png'));bpy.ops.render.render(write_still=True)
render('new-cut')
bpy.data.objects['Infantry • LOD0'].hide_render=True
bpy.ops.import_scene.gltf(filepath=str(src/'infantry-lod0.glb'))
mesh=next(o for o in bpy.context.selected_objects if o.type=='MESH')
rig=mesh.find_armature()
if rig:
    idle=next((a for a in bpy.data.actions if a.name.startswith('Idle')),None)
    if idle and rig.animation_data:
        for track in rig.animation_data.nla_tracks:track.mute=True
        rig.animation_data.action=idle
s.frame_set(1)
m=bpy.data.materials.new('Legacy game atlas');m.use_nodes=True;nt=m.node_tree;bs=nt.nodes.get('Principled BSDF')
def atlas(kind):
    node=nt.nodes.new('ShaderNodeTexImage');node.image=bpy.data.images.load(str(src/('land-'+kind+'.png')))
    if kind!='basecolor':node.image.colorspace_settings.name='Non-Color'
    return node.outputs['Color']
nt.links.new(atlas('basecolor'),bs.inputs['Base Color'])
sep=nt.nodes.new('ShaderNodeSeparateColor');nt.links.new(atlas('orm'),sep.inputs[0]);nt.links.new(sep.outputs['Green'],bs.inputs['Roughness']);nt.links.new(sep.outputs['Blue'],bs.inputs['Metallic'])
nm=nt.nodes.new('ShaderNodeNormalMap');nt.links.new(atlas('normal'),nm.inputs[1]);nt.links.new(nm.outputs[0],bs.inputs['Normal'])
mesh.data.materials.clear();mesh.data.materials.append(m)
render('old-cut')
