"""Generate all three asset LODs in Blender 4.3.2. Run with -- [artillery|light-tank|medium-tank|heavy-tank]."""
import sys,math,tempfile
from pathlib import Path
import bpy
from mathutils import Vector
src=Path(__file__).resolve().parent
repo=src.parents[2]
sys.dont_write_bytecode=True
sys.path[:0]=[str(src),str(src.parent/'aircraft')]
from build import build_mesh,preview_material
from models import tank,artillery,SPECS,beltpos
from airbase import field
from support import vehicle
from math import sin,cos,tau

def animate(s,rig,name,particles):
    for bone in rig.pose.bones:
        bone.rotation_mode='XYZ'
    rig.animation_data_create()
    lengths={'Idle':90,'Walk':86,'Run':50,'Retreat':110,'Reverse':100}
    if name=='airbase': lengths={'Idle':1}
    if name=='artillery':lengths.update(Walk=54,Run=37,Retreat=73,Reverse=80)
    for clip,frames in lengths.items():
        act=bpy.data.actions.new(clip);act.use_fake_user=True;rig.animation_data.action=act
        forward=0 if clip=='Idle' else -1 if clip=='Reverse' else 1
        for f in range(frames+1):
            t=f/frames;a=t*tau;bones=rig.pose.bones
            def key(n,path,value):
                b=bones[n];setattr(b,path,value);b.keyframe_insert(path,frame=f,group=n)
            amp={'Idle':.001,'Walk':.012,'Run':.029,'Retreat':.018,'Reverse':.009}[clip]
            if name=='artillery':
                for sign in (-1,1):
                    prefix=str(sign);key('Wheel.'+prefix,'rotation_euler',(forward*a,0,0))
                    key('Trail.'+prefix,'rotation_euler',((.225+amp*sin(a)) if forward else 0,0,sign*.48 if forward else 0))
                key('Carriage','rotation_euler',(amp*sin(a)*bool(forward),amp*.6*sin(2*a)*bool(forward),0))
            else:
                if name=='airbase': amp=0
                key('Hull','location',(0,0,amp*(.67*sin(a*2)+.33*sin(a*4))))
                key('Hull','rotation_euler',(amp*.68*sin(a),amp*.63*cos(2*a),0))
                for n,revs in s.wheels.items():key(n,'rotation_euler',(forward*a*revs,0,0))
                for n,d,old_a in s.pads:
                    y,z,angle=beltpos(s,d-forward*t*s.length)
                    # Preserve the continuous revolution through the wrap, including the last sample.
                    angle+=tau*(-math.floor((d-forward*t*s.length)/s.length))
                    # beltpos decreases one turn for positive path travel.
                    oy,oz,_=beltpos(s,d)
                    key(n,'location',(0,y-oy,z-oz));key(n,'rotation_euler',(angle-old_a,0,0))
            for bn,kind,j,count in particles:
                life=(t+(j+.29)/count)%1;vary=sin(j*3.13+1.24);sign=1 if j%2 else -1
                active=clip==('Retreat' if kind=='Soot' else 'Run')
                size=0;loc=(0,0,0)
                if active:
                    fade=min(1,max(0,(life-.04)/.1),max(0,(.94-life)/.20))
                    if name=='artillery':
                        # Barrel leads toward -Y. Dust rises at the tire contact
                        # and drifts back toward the folded trails on +Y.
                        y=.12+life*(1.12+.18*vary)
                        if kind=='Dust':
                            loc=(sign*(.90+.17*life),y,.055+.19*life)
                            size=(.10+.47*life)*fade
                        else:
                            loc=(sign*(.90+.21*life),y,.04+.85*life*(1-life))
                            size=(.075+.013*vary)*fade
                    else:
                        x,run,r,_,_,_,roof,_=SPECS[name]
                        if kind=='Soot':
                            loc=(x*.48+.27*life,run*.72+life*.84,roof+.07+life*(1.37+.14*vary));size=(.23+.82*life)*fade
                        elif kind=='Dust':
                            loc=(sign*(x+.47*life),run+life*(1.55+.24*vary),.11+.47*life);size=(.18+.85*life)*fade
                        else:
                            loc=(sign*(x+.44*life),run+1.45*life,.07+2.55*life*(1-life));size=(.106+.024*vary)*fade
                key(bn,'location',loc);key(bn,'scale',(max(size,.00001),)*3)
        for curve in act.fcurves:
            for k in curve.keyframe_points:k.interpolation='LINEAR'
        rig.animation_data.action=None;tr=rig.animation_data.nla_tracks.new();tr.name=clip;tr.strips.new(clip,0,act);tr.mute=True
    rig.animation_data.action=bpy.data.actions['Idle']
    bpy.context.scene.frame_start=0;bpy.context.scene.frame_end=89;bpy.context.scene.frame_set(0)
    return lengths

def build_unit(name,lod,atlas,motion):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = field(lod) if name=='airbase' else vehicle(name,lod) if name in ('anti-air','airplane-truck') else artillery(lod) if name=='artillery' else tank(name,lod)
    out=repo/'unit-art/assets/land-armor'/name;out.mkdir(parents=True,exist_ok=True)
    obj=build_mesh(s,name+' LOD '+str(lod),preview_material(atlas))
    data=bpy.data.armatures.new('Running gear');rig=bpy.data.objects.new(name+' rig',data);bpy.context.collection.objects.link(rig)
    base={k:(p,s.parents.get(k)) for k,p in s.pivots.items()}
    effect=None;particles=[]
    if motion and lod<2 and name not in ('anti-air','airplane-truck','airbase'):
        # The field piece has no engine. Reuse only the dust and clod emitters.
        import runpy
        env={'lod':lod,'enable_soot':name!='artillery','base':base,'bpy':bpy,'S':bpy.context.scene,'Vector':Vector,'math':math,'sin':sin,'cos':cos,'pi':math.pi}
        env=runpy.run_path(str(src.parent/'armored-car/effects.py'),init_globals=env)
        effect,particles=env['effectmesh'],env['fxparts']
    rig.select_set(True);bpy.context.view_layer.objects.active=rig;bpy.ops.object.mode_set(mode='EDIT')
    for n,(pos,parent) in base.items():
        b=data.edit_bones.new(n);b.head=pos;b.tail=Vector(pos)+Vector((0,.14,0))
        if parent:b.parent=data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in (obj,effect):
        if o is not None:o.parent=rig;o.modifiers.new('Rigid skin','ARMATURE').object=rig
    if motion:animate(s,rig,name,particles)
    bpy.ops.object.select_all(action='DESELECT')
    for o in (obj,effect,rig):
        if o is not None:o.select_set(True)
    bpy.context.scene.render.fps=30
    bpy.ops.export_scene.gltf(filepath=str(out/f'{name}-lod{lod}.glb'),use_selection=True,export_animations=motion,export_animation_mode='ACTIONS',export_force_sampling=True,export_frame_range=False)
    if lod==0:
        bpy.context.preferences.filepaths.save_version=0;rig.hide_set(True);bpy.context.view_layer.objects.active=obj
        for area in bpy.context.screen.areas:
            if area.type=='VIEW_3D':
                v=area.spaces.active;v.region_3d.view_distance=9;v.region_3d.view_location=(0,0,.95);v.region_3d.view_rotation=Vector((-1,1.4,-.92)).to_track_quat('-Z','Y');v.overlay.show_overlays=False;v.shading.color_type='TEXTURE'
        bpy.ops.wm.save_as_mainfile(filepath=str(out/(name+'.blend')),compress=True)
    obj.data.calc_loop_triangles();print('MODEL',name,lod,len(obj.data.loop_triangles),flush=True)

args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
motion='--static' not in args
with tempfile.TemporaryDirectory() as temp:
    im=bpy.data.images.load(str(repo/'public/models/land/land-basecolor.png'))
    atlas=Path(temp)/'land-basecolor.png';im.scale(256,256);im.filepath_raw=str(atlas);im.file_format='PNG';im.save()
    for name in [a for a in args if not a.startswith('--')] or ['artillery',*SPECS,'anti-air','airplane-truck','airbase']:
        lods=[int(a.split('=')[1]) for a in args if a.startswith('--lod=')] or range(3)
        for lod in lods:build_unit(name,lod,atlas,motion)
