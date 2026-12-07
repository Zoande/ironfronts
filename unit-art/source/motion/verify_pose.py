import bpy,sys,math,json
from mathutils import Vector
s=bpy.context.scene
rig=next(o for o in s.objects if o.type=='ARMATURE')
mesh=next(o for o in s.objects if o.type=='MESH' and o.find_armature()==rig)
for a in bpy.data.actions:
    rig.animation_data.action=a
    ends=[];ankle_gap=0;wrist_gap=0;grip_error=0;floor_min=10;daily=[]
    err=0
    for i in range(int(a.frame_range[0]),int(a.frame_range[1])+1):
        s.frame_set(i);b=rig.pose.bones
        for side in ['R','L']:
            for u,v in [('Thigh','Shin'),('Shin','Foot')]:
                ankle_gap=max(ankle_gap,(b[side+u].tail-b[side+v].head).length)
            wrist_gap=max(wrist_gap,(b[side+'Forearm'].tail-b[side+'Hand'].head).length)
        grip=[(b[k].matrix@rig.data.bones[k].matrix_local.inverted()) for k in ['LHand','RHand','Weapon']]
        grip_error=max(grip_error,max(abs(x[r][c]-grip[0][r][c]) for x in grip for r in range(4) for c in range(4)))
        if i in (a.frame_range[0],a.frame_range[1]):ends.append([p.matrix.copy() for p in b])
        if i%2==0:
            floor_min=min(floor_min,min(v.co.z for v in mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices))
    err=max(abs(x[r][c]-y[r][c]) for x,y in zip(*ends) for r in range(4) for c in range(4))
    print('QA',a.name, 'leg_gap',round(ankle_gap,4),'wrist_gap',round(wrist_gap,4),'grip',round(grip_error,6),'floor',round(floor_min,6),'seam',round(err,6),flush=True)
    assert ankle_gap<.001 and wrist_gap<.001, 'Disconnected limb'
    assert abs(floor_min)<.001 and grip_error<.0001 and err<.0001, 'Contact, grip, or loop mismatch'
