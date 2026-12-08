"""Generate the blue four-engine maritime flying boat and its three review LODs."""
from pathlib import Path
import sys
import tempfile
import bpy
import numpy as np
from mathutils import Vector

root=Path(__file__).resolve().parents[3]
sys.dont_write_bytecode=True
sys.path.insert(0,str(root/'unit-art/source/aircraft'))
from build import add_rig, build_mesh, preview_material
from designs import DESIGNS
from geometry import OLIVE, GREEN, LINEN, METAL
from model import assemble
from motion import FLIGHT

name='naval-bomber'
FLIGHT[name]=(120,22,10)
# High wing and a deep stepped boat hull distinguish the patrol aircraft at map scale.
design=dict(DESIGNS['heavy-bomber'])
design.update(
    span=31.4, paint=OLIVE, secondary=GREEN, belly=LINEN,
    body=[(-10.9,.18,.39,.01),(-10.35,.67,.91,-.06),(-9.44,1.08,1.30,-.13),
          (-8.30,1.27,1.47,-.03),(-6.05,1.40,1.52,.04),(-3.55,1.47,1.53,.10),
          (.88,1.40,1.45,.12),(4.30,1.07,1.15,.22),(6.92,.74,.84,.38),
          (9.13,.53,.58,.52),(10.36,.32,.41,.62),(11.6,.12,.17,.72)],
    wing=[(x*1.07,le,te,z+.96+.12*min(x,3),t) for x,le,te,z,t in design['wing']],
    engines=[(x*1.07,y,z+1.25,r,p,b) for x,y,z,r,p,b in design['engines']],
    fins=[(0,[(6.85,.78),(7.81,1.69),(8.70,3.55),(9.82,4.59),(10.81,4.75),
              (11.32,4.31),(11.34,.66)],.24)],
)
out=root/'unit-art/assets/aircraft/naval-bomber'
out.mkdir(parents=True,exist_ok=True)
with tempfile.TemporaryDirectory() as temp:
    texture=Path(temp)/'maritime-paint.png'
    atlas=bpy.data.images.load(str(root/'public/models/land/land-basecolor.png'))
    atlas.scale(256,256)
    pixels=np.array(atlas.pixels[:],dtype='float32').reshape(256,256,4)
    for tile,color in [(OLIVE,(.027,.12,.27)),(GREEN,(.095,.27,.44))]:
        y,x=divmod(tile,4)
        patch=pixels[y*64:(y+1)*64,x*64:(x+1)*64,:3]
        light=patch.mean(axis=2,keepdims=True)
        patch[:]=np.clip(light/max(.001,float(light.mean())),.65,1.45)*color
    atlas.pixels.foreach_set(pixels.ravel())
    atlas.filepath_raw=str(texture);atlas.file_format='PNG';atlas.save()
    for lod in range(3):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        shape=assemble(name,design,lod)
        shape.group='Airframe'
        for side in (-1,1):
            x=side*10.15
            # Wingtip stabilizer floats with a paired, splayed strut.
            for y in (-1.36,.72):
                shape.tube((x-side*.30,y,1.72),(x,y+.24,-.36),.105,METAL,(8,6,4)[lod])
            shape.body(x,[(-2.87,.05,.07,-.37),(-2.26,.33,.31,-.49),
                          (-.62,.50,.40,-.55),(1.21,.43,.33,-.46),(2.19,.07,.11,-.33)],
                       (12,8,5)[lod],lambda j,i: OLIVE if i<3 else LINEN)
        # Prominent hull step, narrowing toward the stern.
        shape.body(0,[(-9.80,.10,.08,-.83),(-7.20,.69,.36,-1.16),
                      (-1.12,1.14,.47,-1.29),(-.86,.97,.15,-1.17),(4.44,.52,.13,-.78)],
                   (10,8,5)[lod],lambda j,i: LINEN)
        obj=build_mesh(shape,name,preview_material(texture))
        rig=add_rig(shape,obj,name)
        obj.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(out/f'{name}-lod{lod}.glb'),use_selection=True,
            export_yup=True,export_animations=True,export_animation_mode='ACTIONS',export_force_sampling=True)
        if lod==0:
            bpy.context.preferences.filepaths.save_version=0
            rig.hide_set(True)
            for area in bpy.context.screen.areas:
                if area.type=='VIEW_3D':
                    view=area.spaces.active
                    view.region_3d.view_distance=40
                    view.region_3d.view_rotation=Vector((-1,1.5,-1.05)).to_track_quat('-Z','Y')
                    view.overlay.show_overlays=False;view.shading.color_type='TEXTURE'
            bpy.ops.wm.save_as_mainfile(filepath=str(out/f'{name}.blend'),compress=True)
