import bpy, sys, math
from math import sin,cos,pi
from mathutils import Vector, Matrix
from pathlib import Path
unit=sys.argv[-1]; militia=unit=='militia'
out=(Path(__file__).resolve().parents[2] / 'assets' / 'motion');scene=bpy.context.scene
rig=next(o for o in scene.objects if o.type=='ARMATURE')
mesh=next(o for o in scene.objects if o.type=='MESH' and o.find_armature()==rig)
rig.hide_set(False); rig.animation_data_clear(); rig.animation_data_create()
rest={b.name:b.matrix_local.copy() for b in rig.data.bones}
head={b.name:b.head_local.copy() for b in rig.data.bones};tails={b.name:b.tail_local.copy() for b in rig.data.bones}
def vec(v): return Vector(v)
def move(v): return Matrix.Translation(v)
def rot(x=0,y=0,z=0):return Matrix.Rotation(z,4,'Z')@Matrix.Rotation(y,4,'Y')@Matrix.Rotation(x,4,'X')
def pivot(p,r):return move(p)@r@move(-p)
def clamp(x,a,b):return max(a,min(b,x))
def hermite(t):return t*t*(3-2*t)
def smooth(t):return hermite(clamp(t,0,1))
def directed(name,p,q):
    return move(p)@(tails[name]-head[name]).rotation_difference(q-p).to_matrix().to_4x4()@move(-head[name])
def solve(upper,lower,start,end,pole):
    axis=(end-start).normalized();l0=(tails[upper]-head[upper]).length;l1=(tails[lower]-head[lower]).length
    d=clamp((end-start).length,abs(l0-l1)+1e-5,l0+l1-.00005)
    along=(l0*l0-l1*l1+d*d)/(2*d);perp=(pole-axis*pole.dot(axis)).normalized()
    joint=start+axis*along+perp*math.sqrt(max(0,l0*l0-along*along))
    return directed(upper,start,joint),directed(lower,joint,end)
def owned(v,name):
    return any(mesh.vertex_groups[g.group].name==name and g.weight>.5 for g in v.groups)
# Let the boot quarters and gaiter bottoms flex together around the ankle.
for side in ('R','L'):
    foot=side+'Foot';shin=side+'Shin'
    for v in mesh.data.vertices:
        z=v.co.z
        if .138<z<.255 and (owned(v,foot) or owned(v,shin)):
            w=smooth((z-.14)/.11)
            mesh.vertex_groups[foot].add([v.index],1-w,'REPLACE')
            mesh.vertex_groups[shin].add([v.index],w,'REPLACE')
# Blend the tunic across the belt; rigid accessories keep their original assignments.
for v in mesh.data.vertices:
    z=v.co.z
    if .89<z<1.10 and (owned(v,'Chest') or owned(v,'Pelvis')) and abs(v.co.x)<.21 and abs(v.co.y)<.158:
        a=smooth((z-.89)/.21)
        mesh.vertex_groups['Chest'].add([v.index],a,'REPLACE');mesh.vertex_groups['Pelvis'].add([v.index],1-a,'REPLACE')
sole={}
for side in ('L','R'):
    name=side+'Foot';sole[side]=[v.co-head[name] for v in mesh.data.vertices if owned(v,name) and v.co.z<.12]
# Cycle lengths in frames at 30 Hz, contact fraction, stride per cycle, and swing clearance.
cycles={'Idle':(124 if militia else 140,1,0,0),'Walk':(38 if militia else 35,.626,1.08 if militia else 1.22,.095),
        'Retreat':(47 if militia else 45,.68,.78 if militia else .90,.055),
        'HurriedWalk':(28 if militia else 26,.555,1.38 if militia else 1.49,.145)}
scene.render.fps=30
for name,(frames,contact,stride,clearance) in cycles.items():
    idle=name=='Idle';low=name=='Retreat';fast=name=='HurriedWalk'
    act=bpy.data.actions.new(name);act.use_fake_user=True
    rig.animation_data.action=act;prev={}
    for i in range(frames+1):
        p=(i%frames)/frames;t=2*pi*p
        # The pelvis passes over the weighted foot before crossing to the other side.
        if idle: sway=(.012 if militia else .006)*sin(t);drop=-.016+.002*sin(t);pitch=.018;twist=.008*sin(t)
        else:
            sway=(.032 if low else .024)*sin(t-.38)
            drop=(-.093 if low else -.068 if fast else -.060) - (.011 if low else .021 if fast else .014)*cos(2*t-.65)
            pitch=(.25 if low else .19 if fast else .069)+( .035 if militia else -.014)
            twist=(.05 if low else .075 if fast else .061)*cos(t)
        D={'Root':Matrix.Identity(4)}
        shift=vec((sway,(-.022 if fast else .012 if low else 0),drop))
        D['Pelvis']=move(shift)@pivot(head['Pelvis'],rot(.035 if low else .012, -.012*sin(t),-twist*.60))
        def chest():
            breath=.014*sin(t) if idle else .013*sin(2*t-.7)
            r=rot(pitch+breath, (.016 if low else .014)*sin(t),twist)
            return D['Pelvis']@pivot(head['Chest'],r)
        D['Chest']=chest()
        hp=(.23+.045*sin(t-.7) if low else -.088 if fast else -.036) if not idle else .02+.017*sin(t+.4)
        headturn=(.13 if militia else .075)*sin(t-.65) if idle else (.076 if low else .018)*sin(t+.6)
        D['Head']=D['Chest']@pivot(head['Head'],rot(hp,.013*cos(t-.15),headturn))
        for side,phase,sign in [('R',p,-1),('L',(p+.5)%1,1)]:
            thigh,shin,foot=[side+j for j in ('Thigh','Shin','Foot')]
            if idle:
                ankle=head[foot].copy();ankle.z-=.014;angle=0
            else:
                q=phase/contact if phase<contact else (phase-contact)/(1-contact)
                if phase<contact:
                    pos=stride*(phase-contact/2)
                    angle=-.15*(1-smooth(q/.25))+(.29 if low else .48)*smooth((q-.69)/.31)
                    lift=0
                else:
                    pos=stride*(phase-contact/2-hermite(q))
                    lift=clearance*sin(pi*q)**1.35
                    angle=(.29 if low else .48)*(1-smooth(q/.73))-.15*smooth((q-.45)/.55)
                footrot=rot(angle)
                floorvert=min(sole[side],key=lambda v:(footrot@v).z)
                # Rock around the trailing toe/leading heel while their contact points move at ground speed.
                delta=(footrot@floorvert)-floorvert
                ankle=vec((sign*(.134 if militia else .119)+sign*.014*(lift/max(.001,clearance)),pos-delta.y,-(footrot@floorvert).z+lift))
            hip=D['Pelvis']@head[thigh]
            D[thigh],D[shin]=solve(thigh,shin,hip,ankle,vec((sign*.115,-1,.08)))
            D[foot]=move(ankle)@rot(angle)@move(-head[foot])
        # Solve both wrists to a single rigid carry transform, with world-space elbow poles.
        carry=vec((0,-.242,1.22))
        lift=(-.135 if low else .024 if fast else .0)
        lateral=(.012 if militia else .006)*sin(t)
        carryrot=rot((.08 if low else .016)*cos(t),(.20 if low else -.04 if fast else 0)+.022*sin(t),.012*sin(t))
        Dgrip=D['Chest']@move((lateral,.003 if idle else -.022,lift+.006*sin(t-.4)))@pivot(carry,carryrot)
        for side,sign in [('R',-1),('L',1)]:
            arm,fore,hand=[side+j for j in ('Arm','Forearm','Hand')]
            start=D['Chest']@head[arm];wrist=Dgrip@head[hand]
            axis=(head[hand]-head[arm]).normalized();offset=head[fore]-head[arm];pole=D['Chest'].to_3x3()@(offset-axis*axis.dot(offset))
            D[arm],D[fore]=solve(arm,fore,start,wrist,pole)
            D[hand]=Dgrip
        D['Weapon']=Dgrip;D['Muzzle']=Dgrip
        for b in rig.pose.bones:
            n=b.name;par=D[b.parent.name] if b.parent else Matrix.Identity(4)
            basis=rest[n].inverted()@par.inverted()@D[n]@rest[n]
            loc,quat,sc=basis.decompose()
            if n in prev:quat.make_compatible(prev[n])
            prev[n]=quat.copy();b.rotation_mode='QUATERNION';b.rotation_quaternion=quat;b.location=loc
            b.keyframe_insert('rotation_quaternion',frame=i,group=n)
            b.keyframe_insert('location',frame=i,group=n)
    for fc in act.fcurves:
        for k in fc.keyframe_points:k.interpolation='LINEAR'
    rig.animation_data.action=None
    track=rig.animation_data.nla_tracks.new();track.name=name;track.strips.new(name,0,act);track.mute=True
rig.animation_data.action=bpy.data.actions['Walk'];scene.frame_start=0;scene.frame_end=cycles['Walk'][0]-1;scene.frame_set(0)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.object.select_all(action='DESELECT');mesh.select_set(True);rig.select_set(True);bpy.context.view_layer.objects.active=rig
rig.show_in_front=False;rig.data.display_type='STICK'
bpy.ops.wm.save_as_mainfile(filepath=str(out/(unit+'.blend')),compress=True)
bpy.ops.export_scene.gltf(filepath=str(out/(unit+'.glb')),use_selection=True,export_yup=True,export_animations=True,
    export_animation_mode='ACTIONS',export_force_sampling=True,export_frame_range=False,export_optimize_animation_size=True)
print('EXPORTED',unit,cycles,flush=True)
