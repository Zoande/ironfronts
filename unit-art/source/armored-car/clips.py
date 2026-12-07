"""In-place vehicle cycles. Forward faces -Y in Blender. Scale puff bones from zero between uses."""
S.render.fps=30
cycles={'Idle':(90,0),'Walk':(46 if early else 42,1),'Run':(31 if early else 28,2),
        'Retreat':(76 if early else 70,1),'Reverse':(60,-1)}
rig.animation_data_create()
def setkey(pb,path,f):
    pb.keyframe_insert(path,frame=f,group=pb.name)
for clip,(frames,turns) in cycles.items():
    action=bpy.data.actions.new(clip);action.use_fake_user=True
    rig.animation_data.action=action
    for f in range(frames+1):
        p=f/frames;t=tau*p
        hull=rig.pose.bones['Hull'];hull.rotation_mode='XYZ'
        amp={'Idle':.002,'Walk':.014,'Reverse':.009,'Retreat':.024,'Run':.029}[clip]
        hull.location=(0,0,amp*(.67*sin(t*2)+.33*sin(t*4+.4)))
        hull.rotation_euler=(amp*(.65*sin(t+.4)+.29*sin(3*t)),amp*.72*sin(t-.7),0)
        setkey(hull,'location',f);setkey(hull,'rotation_euler',f)
        for label,ax,spin in wheeldefs:
            kn=rig.pose.bones[ax];kn.rotation_mode='XYZ'
            steer={'Idle':0,'Walk':.06,'Run':.084,'Retreat':.10,'Reverse':.14}[clip]
            kn.rotation_euler.z=steer*(sin(t)+.2*sin(2*t))*int(label.endswith('F'))
            setkey(kn,'rotation_euler',f)
            wheel=rig.pose.bones[spin];wheel.rotation_mode='XYZ';wheel.rotation_euler.x=turns*t
            setkey(wheel,'rotation_euler',f)
        if 'Whip' in base:
            whip=rig.pose.bones['Whip'];whip.rotation_mode='XYZ';whip.rotation_euler=(amp*2*sin(2*t-.6),amp*1.6*sin(t-1.0),0);setkey(whip,'rotation_euler',f)
        for bn,kind,j,count in fxparts:
            b=rig.pose.bones[bn];b.rotation_mode='XYZ';active=(kind=='Soot' and clip=='Retreat') or (kind!='Soot' and clip=='Run')
            life=(p+(j+.33)/count)%1;side=1 if j%2 else -1
            variation=sin(j*3.13+1.24);size=0;loc=(0,0,0);rx=0;rz=0
            if active:
                # A zero-size guard interval masks particle recycling at every wrap.
                fade=min(1,max(0,(life-.04)/.10),max(0,(.94-life)/.20))
                if kind=='Soot':
                    loc=((.56 if early else .24)+.34*life+.14*life*sin(j*2.7+life*3),-1.14+life*(.81+.12*variation),
                         (1.47 if early else 1.30)+life*(1.54+.12*variation))
                    size=(.27+.79*life)*fade;rz=life*.8+j*.9
                elif kind=='Dust':
                    loc=(side*((.95 if early else .845)+.44*life+.08*variation),
                         (1.31 if early else 1.195)+.11+life*(1.55+.38*variation),.12+.54*life+.06*variation*life)
                    size=(.19+.75*life)*fade;rz=life+j*.93
                else:
                    loc=(side*((.95 if early else .845)+life*(.30+.13*variation)),(1.31 if early else 1.195)+.12+1.36*life,
                         .061+.82*4*life*(1-life)*(.72+.16*variation))
                    size=(.118+.033*variation)*fade;rx=4.8*life;rz=2*j+life*3
            # Invisible bones are non-singular to support matrix decomposition on import.
            size=max(.00001,size);b.location=loc;b.scale=(size,size,size*(1.36 if kind=='Soot' else 1));b.rotation_euler=(rx,0,rz)
            for path in ['location','scale','rotation_euler']:setkey(b,path,f)
    for curve in action.fcurves:
        for key in curve.keyframe_points:key.interpolation='LINEAR'
    rig.animation_data.action=None
    track=rig.animation_data.nla_tracks.new();track.name=clip;track.strips.new(clip,0,action);track.mute=True
rig.animation_data.action=bpy.data.actions['Idle'];S.frame_start=0;S.frame_end=cycles['Idle'][0]-1;S.frame_set(0)
