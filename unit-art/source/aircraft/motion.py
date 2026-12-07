"""In-place review clips. Hinge axes follow each swept wing; forward translation belongs to the viewer."""
from math import cos, radians, sin, tau

import bpy

# Period in frames, maximum banking attitude, propeller revolutions per loop.
FLIGHT = {
    "light-fighter": (72, 39, 8),
    "medium-bomber": (96, 28, 9),
    "heavy-bomber": (120, 21, 10),
}


def animate(rig,name):
    scene=bpy.context.scene
    scene.render.fps=24
    frames,angle,turns=FLIGHT[name]
    scene.frame_start=0
    scene.frame_end=frames
    rig.animation_data_create()
    for clip,hand in [("Cruise",0),("BankLeft",-1),("BankRight",1)]:
        action=bpy.data.actions.new(clip)
        action.use_fake_user=True
        rig.animation_data.action=action
        for f in range(0,frames+1,2):
            t=tau*f/frames
            # The controls lead entry and reverse to recover. At peak bank they neutralize.
            bank=.5*(1-cos(t))
            roll=hand*radians(angle)*bank if hand else radians(2.2)*sin(t)
            pitch=radians(2.0)*bank if hand else radians(.8)*sin(2*t)
            for b in rig.pose.bones:
                b.rotation_mode="XYZ"
                if b.name=="Airframe":
                    b.rotation_euler=(-pitch,roll,-hand*radians(5)*bank)
                elif b.name.startswith("Aileron"):
                    b.rotation_euler=(0,radians(13)*hand*sin(t) if hand else radians(.85)*cos(t),0)
                elif b.name.startswith("Elevator"):
                    direction=1 if b.name.endswith(".R") else -1
                    b.rotation_euler=(0,direction*radians(5.2)*bank if hand else direction*radians(.6)*cos(2*t),0)
                elif b.name.startswith("Propeller"):
                    b.rotation_euler=(0,t*turns,0)
                b.keyframe_insert("rotation_euler",frame=f,group=b.name)
        for curve in action.fcurves:
            for key in curve.keyframe_points:
                key.interpolation="LINEAR"
    rig.animation_data.action=bpy.data.actions["Cruise"]
    scene.frame_set(0)
