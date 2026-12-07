"""Long cruiser miniature with a raked central stack and three stepped twin mounts."""
from escort import bridge, deckhouse, mast, moorings, turret
from shipyard import BLACK, RED, STEEL, boat, funnel, surface_hull

def build(s):
    stations=[(-20,.06),(-18.2,.96),(-14.3,1.87),(-9.5,2.49),(-4,2.68),
              (3,2.72),(9,2.52),(14.6,2.02),(18.1,1.15),(19,.19)]
    if s.lod==2:
        stations=[stations[i] for i in (0,2,4,6,8,9)]
    sheer=lambda y:max(0,-y-10)*.065
    layers=[(-1.48,.61,.92,0),(-.27,.91,.98,0),(.18,.98,.99,.32),(1.37,1,1,1)]
    surface_hull(s,stations,sheer,layers if s.lod<2 else layers[1::2],
                 [RED,BLACK,STEEL] if s.lod<2 else STEEL,12)
    turret(s,-12,1.49,2.62,2.41,2,3.80,primary=True)
    deckhouse(s,0,-7.42,1.37,2.88,3.22,.95)
    turret(s,-7.58,2.32,2.41,2.22,2,3.53)
    deckhouse(s,0,-3.47,1.37,3.67,4.52,1.84)
    bridge(s,-3.63,3.21,3.62,2.83,1.27)
    mast(s,-2.84,4.24,3.53,3.16)
    deckhouse(s,0,1.42,1.37,2.88,4.73,.69)
    funnel(s,0,1.46,2.06,1.04,3.76)
    deckhouse(s,0,6.52,1.37,2.95,3.47,1.19)
    turret(s,12.25,1.37,2.62,2.41,2,3.78,forward=False)
    if s.lod<2:
        for side in (-1,1):
            boat(s,side*1.82,4.58,1.63,3.25)
        s.pipe((0,7.14,2.53),(0,7.37,5.21),.09,STEEL,6)
    if s.lod==0:
        moorings(s,[(x,y,1.42+sheer(y)) for x in (-.64,.64) for y in (-16.60,16.0)])
    s.screw(18.26,-.64,.78)
