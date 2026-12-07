"""Flush-sided escort with a long foredeck, two separated stacks and slim open waist."""
from escort import bridge, deckhouse, mast, moorings, rail, turret
from shipyard import BLACK, GLASS, RED, STEEL, boat, funnel, surface_hull


def build(s):
    lod=s.lod
    st=[(-17.2,.045),(-15.2,.62),(-12.2,1.32),(-8.8,1.79),(-5,2.01),(2.8,2.05),
        (8.5,1.89),(12.6,1.63),(15.1,1.20),(16.25,.66),(16.45,.17)]
    if lod==2:
        st=[st[i] for i in (0,2,4,6,8,10)]
    def sheer(y):
        return max(0,(-y-7)*.07)
    deck=1.02
    layers=[(-1.32,.56,.91,0),(-.33,.90,.97,0),(.18,.97,.99,.32),(deck,1,1,1)]
    surface_hull(s,st,sheer,layers if lod<2 else layers[1::2],
                 [RED,BLACK,STEEL] if lod<2 else STEEL,12)
    fore=[(y,w*.985) for y,w in st if y<-.4]+[(-.35,1.99)]
    surface_hull(s,fore,sheer,[(deck-.04,1,1,1),(1.72,1,1,1)],STEEL,12)
    turret(s,-9.6,1.91,1.76,1.67,1,3.10,primary=True)
    turret(s,11.38,1.02,1.74,1.69,1,3.18,forward=False)
    deckhouse(s,0,-4.75,1.7,2.83,4.35,1.00)
    deckhouse(s,0,-5.30,2.64,3.65,2.38,.25,STEEL)
    bridge(s,-5.00,2.87,2.64,2.60,.91)
    mast(s,-3.89,3.10,3.81,2.70)
    for y,z,h in [(-1.63,1.72,2.94),(4.13,1.02,3.30)]:
        deckhouse(s,0,y,z,1.75,2.35,.44,STEEL)
        if lod==2:
            s.pipe((0,y,z+.40),(0,y+.32,z+h),.61,12,5)
        else:
            funnel(s,0,y,z+.41,.62,h-.41)
    if lod<2:
        deckhouse(s,0,8.35,1.02,2.40,2.63,.69)
        for side in (-1,1):
            boat(s,side*1.55,1.23,1.48,2.74)
        # Clear centerline mounting and an aft signal station.
        s.pipe((0,6.35,1.02),(0,6.35,1.42),.59,STEEL,10)
        s.pipe((-.72,6.35,1.50),(.72,6.35,1.50),.15,12,8)
        s.pipe((0,8.71,1.70),(0,8.87,3.13),.082,STEEL,6)
    if lod==0:
        for side in (-1,1):
            rail(s,[(side*(w-.09),y,deck+sheer(y)+(.70 if y<-.4 else 0)) for y,w in st[1:-1] if y<-.4])
            rail(s,[(side*(w-.09),y,deck) for y,w in st if y>0])
            for i in range(8):
                y=-10.3+i*1.12
                width=next(w1+(w2-w1)*(y-a)/(b-a) for (a,w1),(b,w2) in zip(st,st[1:]) if a<=y<=b)
                s.pipe((side*(width*.982-.025),y,1.42+sheer(y)),(side*(width*.985+.022),y,1.42+sheer(y)),.115,GLASS,10)
            moorings(s,[(side*.76,-12.1,1.72+sheer(-12.1)),(side*.70,14.4,deck)])
            for y in (-1.68,4.17):
                s.pipe((side*.7,y,2.01),(side*1.45,y+1.23,1.35),.052,STEEL,5)
            for i in range(4):
                s.block(side*1.10,8.10+i*.18,1.71,.26,.09,.04,STEEL)
        s.pipe((-.7,-7.15,2.05),(.7,-7.15,2.05),.22,BLACK,10)
    s.screw(15.85,-.54,.66)
