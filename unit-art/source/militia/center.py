# Recenter successive crown sections on the actual cap band axis.
local=Matrix.Rotation(-.09,3,'Z')
forward=local.inverted()
origin=Vector((0,-.06,0))
for ob in parts:
    if ob.name=='Slouch cap' or ob.name=='Crown button':
        stride=16 if ob.name=='Slouch cap' else 8
        for start in range(0,len(ob.data.vertices),stride):
            ring=list(ob.data.vertices)[start:start+stride]
            center=sum((v.co for v in ring),Vector())/len(ring)
            target=origin+forward@Vector((0,-.003,center.z))
            for v in ring:v.co+=Vector((target.x-center.x,target.y-center.y,0))
    if ob.name.startswith('Cap panel welt'):
        for v in ob.data.vertices:
            f=min(1,max(0,(v.co.z-1.752)/.096))
            v.co.x+=.014+.03*f
            v.co.y+=.007+.005*f
