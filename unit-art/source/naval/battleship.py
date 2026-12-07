"""A broad capital ship with a tiered director tower and paired fore and aft main batteries."""
from escort import bridge, deckhouse, mast, moorings, rail, turret
from shipyard import BLACK, IVORY, RED, STEEL, boat, funnel, surface_hull


def build(s):
    lod=s.lod
    st=[(-24.6,.04),(-23.3,.96),(-21.0,2.14),(-17.4,3.54),(-13.8,4.27),
        (-9.1,4.83),(-4.3,5.05),(5.4,5.05),(11.3,4.74),(15.6,4.08),
        (19.8,3.17),(22.7,1.98),(24.0,.73),(24.15,.22)]
    if lod==2:
        st=[st[i] for i in (0,2,4,6,7,9,11,13)]
    def sheer(y):
        return max(0,(-y-12)*.064,(y-17)*.034)
    deck=1.72
    layers=[(-1.6,.64,.91,0),(-.35,.96,.96,0),(.21,1,.98,.17),
            (.40,1.01,.985,.30),(1.33,1.01,.997,.85),(deck,1,1,1)]
    surface_hull(s,st,sheer,layers if lod<2 else [layers[1],layers[4],layers[5]],
                 [RED,BLACK,STEEL,4,14] if lod<2 else [STEEL,14],12)
    # Continuous armored citadel and raised B/X barbette decks.
    deckhouse(s,0,.2,deck,6.58,23.3,.81,STEEL)
    turret(s,-15.60,1.96,3.35,3.30,3,5.30,primary=True)
    turret(s,-10.65,2.52,3.22,3.17,3,5.08)
    turret(s,10.36,2.52,3.22,3.17,3,5.08,forward=False)
    turret(s,15.48,1.77,3.35,3.30,3,5.30,forward=False)
    # Slab-sided armored tower with open bridge wings and a high optical director.
    for y,z,w,l,h,tile in [(-4.61,2.50,5.45,7.58,1.16,12),
                           (-5.04,3.64,4.35,5.38,.95,STEEL),
                           (-5.71,4.55,5.38,3.38,.29,IVORY),
                           (-5.50,4.81,3.60,3.68,.74,12)]:
        deckhouse(s,0,y,z,w,l,h,tile)
    bridge(s,-5.56,5.53,3.33,3.0,1.12)
    deckhouse(s,0,-5.11,6.63,2.04,1.88,.96,12)
    s.pipe((-1.86,-5.21,7.55),(1.86,-5.21,7.55),.19,STEEL,(12,6,4)[lod])
    deckhouse(s,0,-5.13,7.50,1.46,1.68,.51,STEEL)
    mast(s,-4.1,5.18,4.37,3.86)
    # A single large trunk between the tower and lower aft director.
    deckhouse(s,0,1.27,2.53,3.11,4.08,1.14,12)
    if lod<2:
        funnel(s,0,1.39,3.66,1.00,2.95)
    else:
        s.pipe((0,1.4,3.66),(0,1.73,6.56),1.01,STEEL,6)
    deckhouse(s,0,6.1,2.53,3.89,3.26,1.02,STEEL)
    deckhouse(s,0,6.03,3.52,2.32,2.10,.83,12)
    if lod<2:
        s.pipe((-1.45,6.1,4.42),(1.45,6.1,4.42),.17,STEEL,8)
        for side in (-1,1):
            boat(s,side*2.88,2.32,2.67,4.06)
            for y in (-7.15,-1.82,6.48):
                x=side*3.48
                s.pipe((x,y,deck),(x,y,2.23),.82,STEEL,10)
                deckhouse(s,x,y,2.20,1.42,1.62,.60,12)
                s.pipe((x+side*.35,y,2.55),(x+side*1.50,y-.75,2.73),.10,STEEL,6)
        for x in (-1.64,1.64):
            s.pipe((x,-4.55,4.85),(0,-4.07,8.35),.12,12,8)
    if lod==0:
        for side in (-1,1):
            rail(s,[(side*(w-.10),y,deck+sheer(y)) for y,w in st[1:-1]])
            for y in (-12.7,-8.4,-2.62,3.48,8.8,12.45):
                for i in range(3):
                    cy=y+i*.42
                    w=next(wa+(wb-wa)*(cy-a)/(b-a) for (a,wa),(b,wb) in zip(st,st[1:]) if a<=cy<=b)
                    s.pipe((side*(w-.03),cy,1.50+sheer(cy)),(side*(w+.085),cy,1.50+sheer(cy)),.106,BLACK,10)
            moorings(s,[(side*1.35,-20.4,deck+sheer(-20.4)),(side*1.45,20.3,deck+sheer(20.3))])
            for y in (.70,3.96):
                s.pipe((side*2.34,y,2.63),(side*3.09,y,3.87),.098,IVORY,7)
            for cy in (-7.35,-3.0):
                s.pipe((side*2.0,cy,3.81),(side*2.0,cy,4.23),.29,STEEL,12)
                s.pipe((side*2.0,cy,4.23),(side*2.0,cy,4.41),.41,12,14,end=.35)
            for i in range(7):
                s.block(side*1.63,-1.32+i*.35,2.55,.65,.16,.16,STEEL)
        for y in (-20.3,19.5):
            s.pipe((-.74,y,2.29),(.74,y,2.29),.28,STEEL,12)
        # Wire stays, jackstaff and cross-braced signaling yard.
        for side in (-1,1):
            s.pipe((0,-3.9,8.74),(side*2.42,-.75,3.72),.04,STEEL,5)
            s.pipe((side*1.95,-3.92,8.64),(0,-4.05,9.42),.035,STEEL,4)
        s.pipe((0,22.58,1.95),(0,22.82,3.69),.065,STEEL,6)
    s.screw(22.64,-.68,1.04)
