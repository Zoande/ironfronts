"""Campaign clips and three meshes for the reviewed infantry rigs (Blender 4.3)."""
import bpy
import math
import sys
from pathlib import Path
from mathutils import Matrix, Vector

root=Path(__file__).resolve().parents[3]
out=root/'public/models/land'
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
for family in args or ['infantry','militia']:
    bpy.ops.wm.open_mainfile(filepath=str(root/f'unit-art/assets/motion/{family}.blend'))
    rig=next(o for o in bpy.context.scene.objects if o.type=='ARMATURE')
    obj=next(o for o in bpy.context.scene.objects if o.type=='MESH' and o.find_armature()==rig)
    rig.hide_set(False)
    image=next(n.image for n in obj.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE')
    (out/f'{family}-color.png').write_bytes(image.packed_file.data)
    bones=rig.data.bones
    head={b.name:b.head_local.copy() for b in bones}
    rest={b.name:b.matrix_local.copy() for b in bones}
    def translation(p):return Matrix.Translation(Vector(p))
    def rotate(p,angle,axis):
        return translation(p)@Matrix.Rotation(angle,4,axis)@translation(-p)
    def bend(upper,lower,start,end,pole):
        p,q,r=head[upper],head[lower],bones[lower].tail_local
        axis=(end-start).normalized();a=(q-p).length;b=(r-q).length
        d=max(abs(a-b)+.0001,min((end-start).length,a+b-.0001))
        along=(a*a-b*b+d*d)/(2*d);perp=(pole-axis*pole.dot(axis)).normalized()
        elbow=start+axis*along+perp*math.sqrt(max(0,a*a-along*along))
        for name,src,dst in [(upper,start,elbow),(lower,elbow,end)]:
            v=bones[name].tail_local-head[name]
            pose[name]=translation(src)@v.rotation_difference(dst-src).to_matrix().to_4x4()@translation(-head[name])
    def smooth(t):
        t=max(0,min(1,t));return t*t*(3-2*t)
    scene=bpy.context.scene
    for name in ['Deploy','Fire','Reload','Death']:
        act=bpy.data.actions.new(name);act.use_fake_user=True
        rig.animation_data.action=act
        frames=60;prior={}
        for i in range(frames+1):
            t=i/frames
            place=smooth(t/.65)*(1-smooth((t-.72)/.28))
            kick=math.exp(-((t-.17)/.051)**2)
            drop=.32+(.32*place if name=='Deploy' else .025*kick if name=='Fire' else .07*math.sin(math.pi*t)**2)
            if name=='Death':drop=.32
            pose={'Root':Matrix.Identity(4),'Pelvis':translation((0,.025,-drop))}
            pose['Chest']=pose['Pelvis']@rotate(head['Chest'],.14+(.42*place if name=='Deploy' else -.095*kick),'X')
            pose['Head']=pose['Chest']@rotate(head['Head'],-.12+(.33*place if name=='Deploy' else 0),'X')
            for side,sign in [('R',-1),('L',1)]:
                foot=side+'Foot';ankle=head[foot]+Vector((0,.25 if sign<0 else -.16,0))
                bend(side+'Thigh',side+'Shin',pose['Pelvis']@head[side+'Thigh'],ankle,Vector((sign*.1,-1,.1)))
                pose[foot]=translation(ankle-head[foot])
            gun=head['Weapon'];axis=(head['Muzzle']-gun).normalized()
            direction=Vector((.45,-.78,-.46)) if name=='Deploy' else Vector((.02,-1,.025+kick*.035))
            swivel=axis.rotation_difference(direction.normalized()).to_matrix().to_4x4()
            grip=Vector((-.075,-.31,1.42-drop))
            if name=='Deploy':grip+=Vector((0,-.045,-.28*place))
            if name=='Reload':grip.z-=.18*math.sin(math.pi*t)**2
            grip.y+=.074*kick if name=='Fire' else 0
            gripTransform=translation(grip)@swivel@translation(-gun)
            for side,sign in [('R',-1),('L',1)]:
                hand=side+'Hand';wrist=gripTransform@head[hand]
                if name=='Deploy' and side=='L':wrist+=Vector((.04,-.20,-.11))*place
                bend(side+'Arm',side+'Forearm',pose['Chest']@head[side+'Arm'],wrist,Vector((sign*.7,.05,-1)))
                pose[hand]=translation(wrist-(gripTransform@head[hand]))@gripTransform
            pose['Weapon']=gripTransform;pose['Muzzle']=gripTransform
            if name=='Death':
                fall=rotate(Vector((0,0,.06)),1.44*smooth(t),'X')
                pose={n:fall@m for n,m in pose.items()}
            for b in rig.pose.bones:
                n=b.name;par=pose[b.parent.name] if b.parent else Matrix.Identity(4)
                loc,rot,_=(rest[n].inverted()@par.inverted()@pose[n]@rest[n]).decompose()
                if n in prior:rot.make_compatible(prior[n])
                prior[n]=rot.copy();b.rotation_mode='QUATERNION';b.rotation_quaternion=rot;b.location=loc
                b.keyframe_insert('rotation_quaternion',frame=i,group=n);b.keyframe_insert('location',frame=i,group=n)
        rig.animation_data.action=None
        track=rig.animation_data.nla_tracks.new();track.name=name;track.strips.new(name,0,act);track.mute=True
    for a,b in [('HurriedWalk','Run'),('Retreat','Reverse')]:
        bpy.data.actions[a].name=b
    bpy.ops.object.select_all(action='DESELECT');obj.select_set(True);rig.select_set(True)
    for lod,ratio in enumerate([1,.49,.20]):
        if lod:
            mod=obj.modifiers.new('Map scale','DECIMATE');mod.ratio=ratio
            obj.modifiers.move(len(obj.modifiers)-1,0)
        bpy.ops.export_scene.gltf(filepath=str(out/f'{family}-lod{lod}.glb'),use_selection=True,
            export_apply=True,export_materials='NONE',export_texcoords=True,
            export_animations=lod==0,export_animation_mode='ACTIONS',export_frame_range=False)
        if lod:obj.modifiers.remove(mod)
