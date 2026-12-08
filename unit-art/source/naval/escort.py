"""Shared ship fittings, using the existing naval animation socket names."""
import math
from mathutils import Vector
from shipyard import BLACK, GLASS, IVORY, STEEL


def deckhouse(s,x,y,z,w,l,h,tile=12):
    s.block(x,y,z,w,l,h,tile,min(w,l)*.16 if s.lod<2 else 0)


def bridge(s,y,z,w,l,h):
    deckhouse(s,0,y,z,w*.90,l,h*.56,12)
    deckhouse(s,0,y,z+h*.55,w,l,h*.34,GLASS)
    deckhouse(s,0,y,z+h*.88,w*1.08,l*1.05,h*.12,IVORY)
    if s.lod==0:
        for i in (-.32,-.16,0,.16,.32):
            s.block(i*w,y-l*.50,z+h*.55,.075,.07,h*.35,12)
        for side in (-1,1):
            for i in (-.25,0,.25):
                s.block(side*w*.50,y+i*l,z+h*.55,.08,.08,h*.35,12)


def turret(s,y,z,w,length,barrels,reach,forward=True,primary=False):
    # Three sloped armor plates form the roof, with the barbette visible below.
    direction=-1 if forward else 1
    h=w*.46
    ordinal=sum(k.startswith("Turret") for k in s.bones)
    suffix="" if primary else str(ordinal)
    s.bones["Turret"+suffix]=((0,y,z),"Hull")
    s.bones["Gun"+suffix]=((0,y+direction*length*.38,z+h*.74),"Turret"+suffix)
    s.bones["Muzzle"+suffix]=((0,y+direction*reach,z+h*.90),"Gun"+suffix)
    s.group="Turret"+suffix
    if s.lod<2:
        s.pipe((0,y,z-.05),(0,y,z+.23),w*.46,STEEL,14 if s.lod==0 else 8)
    base=z+.19 if s.lod<2 else z
    profile=[(-.36,-.50),(.36,-.50),(.50,-.27),(.50,.28),(.35,.47),(-.35,.47),(-.50,.28),(-.50,-.27)]
    if s.lod==2:
        profile=[(-.42,-.50),(.42,-.50),(.47,.42),(-.47,.42)]
    s.skin([[(x*w*scale,y+dy*length*scale,height) for x,dy in profile]
            for scale,height in [(1,base),(.82,base+h)]],12,STEEL)
    s.group="Gun"+suffix
    for i in range(barrels):
        x=(i-(barrels-1)*.5)*w*.215
        a=(x,y+direction*length*.36,base+h*.58)
        b=(x,y+direction*reach,base+h*.73)
        s.pipe(a,b,w*(.044 if barrels>1 else .059),STEEL,(10,6,3)[s.lod],end=w*.034)
        if s.lod==0:
            s.pipe(a,(x,y+direction*(length*.42+.44),base+h*.60),w*.077,BLACK,10)
    s.group="Hull"


def mast(s,y,z,height,width):
    n=6 if s.lod<2 else 4
    top=z+height
    s.pipe((0,y,z),(0,y+.23,top),.095 if width<2 else .16,STEEL,n,end=.05)
    if s.lod<2:
        for side in (-1,1):
            s.pipe((side*width*.36,y+.84,z),(0,y+.19,top-.80),.089,12,n,end=.055)
        s.pipe((-width/2,y+.15,top-.88),(width/2,y+.15,top-.88),.068,STEEL,n)
    s.flag(0,y+.23,top-.15,width*.65)


def moorings(s,points):
    for x,y,z in points:
        s.block(x,y,z,.48,.96,.10,STEEL,.06)
        for dy in (-.24,.24):
            s.pipe((x,y+dy,z+.10),(x,y+dy,z+.43),.12,BLACK,8)
            s.pipe((x,y+dy,z+.39),(x,y+dy,z+.46),.16,STEEL,8)


def rail(s,path):
    for a,b in zip(path,path[1:]):
        for h in (.28,.55):
            s.pipe((a[0],a[1],a[2]+h),(b[0],b[1],b[2]+h),.026,12,4)
        segments=math.ceil((Vector(a)-Vector(b)).length/1.65)
        for i in range(segments):
            x,y,z=Vector(a).lerp(Vector(b),i/segments)
            s.pipe((x,y,z),(x,y,z+.56),.033,STEEL,5)
