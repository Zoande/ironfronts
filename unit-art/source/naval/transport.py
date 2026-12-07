"""A short ocean freighter with a raised forecastle, two working holds and aft accommodation."""
from shipyard import BLACK, BRASS, CANVAS, GLASS, IVORY, RED, STEEL, WOOD, boat, funnel, surface_hull


def build(s):
    lod=s.lod
    stations=[(-13,.05),(-12.2,.73),(-10.6,1.65),(-8.6,2.38),(-6,2.76),
              (-3,2.92),(4.9,2.92),(8.3,2.78),(10.4,2.20),(11.6,1.28),(12,.40)]
    if lod==2:
        stations=[stations[i] for i in (0,2,4,6,8,10)]
    def sheer(y):
        return max(0,(-y-7)*.12,(y-8)*.075)
    deck=1.38
    layers=[(-1.20,.62,.91,0),(-.52,.90,.96,0),(.15,.98,.98,.35),
            (.31,1,.985,.40),(deck,1,1,1)]
    if lod==2:
        layers=[layers[1],layers[-1]]
    surface_hull(s,stations,sheer,layers,[RED,RED,BLACK,STEEL] if lod<2 else STEEL,12,
                 [(-8.1,-4.3,1.66),(-3.125,1.225,1.66)] if lod<2 else ())
    # Continuous coamings wrap an inset well. The cargo and canvas sit below the rim.
    for index,(y,length) in enumerate([(-6.20,3.8),(-.95,4.35)]):
        w=3.35
        if lod==2:
            s.block(0,y,deck,w,length,.23,STEEL,top=BLACK)
            continue
        s.block(0,y,deck-.58,w,length,.075,BLACK)
        for side in (-1,1):
            s.block(side*(w/2-.08),y,deck-.55,.16,length,1.04,STEEL,top=IVORY)
            s.block(0,y+side*(length/2-.085),deck-.55,w-.32,.17,1.04,STEEL,top=IVORY)
        cover=length*(.27 if index==0 else .44)
        s.block(0,y+length/2-cover/2-.14,deck+.11,w-.34,cover,.25,0 if index else WOOD)
        if lod==0:
            for i in range(3):
                s.block(0,y+length/2-.21-i*cover/3,deck+.36,w-.39,.055,.025,12)
            for x,dy in [(-.71,-.85),(.44,-.68),(.48,.12)]:
                s.block(x,y+dy,deck-.49,.83,.68,.18,WOOD,.04)
                s.block(x,y+dy,deck-.31,.12,.65,.025,12)
    # Aft island. The dark continuous glazing is framed by the ivory bridge wings.
    s.block(0,5.63,deck,3.8,5.03,1.13,12,.32 if lod<2 else 0)
    s.block(0,4.51,2.50,4.55,2.93,.19,11,.33 if lod<2 else 0)
    s.block(0,4.45,2.68,3.24,2.45,.56,11,.26 if lod<2 else 0)
    s.block(0,4.45,3.24,3.26,2.45,.38,GLASS,.25 if lod<2 else 0)
    s.block(0,4.45,3.62,3.62,2.75,.15,12,.32 if lod<2 else 0)
    s.bones["Ensign"]=((0,4.67,5.61),"Hull")
    if lod==2:
        s.pipe((0,6.8,2.52),(0,7.05,4.94),.65,CANVAS,5)
        s.pipe((0,-3.95,deck),(0,-3.95,5.76),.13,IVORY,3)
        s.pipe((0,-3.95,2.1),(0,-7.8,4.05),.13,BRASS,3)
    else:
        funnel(s,0,6.85,2.52,.66,2.37)
        # Two kingposts and a cross tree carry diagonally stowed cargo derricks.
        for side in (-1,1):
            x=side*1.12
            s.pipe((x,-3.88,deck),(x,-3.88,5.66),.14,CANVAS,8,end=.105)
            s.pipe((x,-3.88,2.02),(side*.37,-8.05,4.05),.13,BRASS,8,end=.073)
            if lod==0:
                s.pipe((x,-3.88,5.62),(side*.37,-8.05,4.05),.035,STEEL,5)
                s.pipe((x,-3.88,5.55),(side*2.35,-1.98,1.49),.029,STEEL,5)
            boat(s,side*2.08,6.60,2.14,2.68)
        s.pipe((-1.26,-3.88,5.62),(1.26,-3.88,5.62),.095,IVORY,6)
        s.pipe((0,4.48,3.75),(0,4.67,5.65),.075,CANVAS,6,end=.045)
        s.flag(0,4.67,5.61,.95)
        # Raised foredeck and its centerline windlass.
        nose=[(-12.82,.05),(-11.8,.90),(-10.3,1.60),(-9.02,2.0)]
        surface_hull(s,nose,sheer,[(1.45,.97,1,1),(1.82,.97,1,1)],STEEL,12)
        s.pipe((-.48,-10.28,2.32),(.48,-10.28,2.32),.25,STEEL,8)
    if lod==0:
        # Brush-painted hull number on the parallel waist, legible from either side.
        for side in (-1,1):
            x=side*2.925
            for y,z,length,height in [(0,.98,.71,.105),(0,.66,.095,.34),
                                       (.83,.98,.55,.105),(1.05,.65,.10,.39)]:
                s.block(x,y,z,.025,length,height,IVORY)
        # Rail stanchions follow the waist of the ship without closing the working deck.
        for side in (-1,1):
            rail=[(side*(w-.12),y,deck+sheer(y)) for y,w in stations[2:-1]]
            for a,b in zip(rail,rail[1:]):
                for h in (.28,.55):
                    s.pipe((a[0],a[1],a[2]+h),(b[0],b[1],b[2]+h),.027,12,4)
                for t in (0,.5):
                    x,y,z=[v+(u-v)*t for v,u in zip(a,b)]
                    s.pipe((x,y,z),(x,y,z+.57),.037,STEEL,5)
            for y in (3.54,4.06,4.61,5.16):
                s.block(side*1.634,y,3.22,.045,.080,.41,IVORY)
            for i in range(6):
                y=3.70+.68*i
                s.pipe((side*1.89,y,2.08),(side*1.93,y,2.08),.125,GLASS,10)
            for y in (5.70,7.53):
                s.pipe((side*1.70,y,2.55),(side*2.10,y,3.13),.062,11,6)
            for y in (-10.0,9.40):
                for dy in (-.22,.22):
                    x=side*1.28
                    s.pipe((x,y+dy,deck+sheer(y)),(x,y+dy,deck+sheer(y)+.43),.126,STEEL)
        for x in (-1.05,-.51,0,.51,1.05):
            s.block(x,3.21,3.23,.09,.07,.40,IVORY)
        # Mushroom vents with broad caps on the engine casing.
        for x in (-1.14,1.14):
            s.pipe((x,7.46,2.51),(x,7.46,3.02),.16,12)
            s.pipe((x,7.46,3.02),(x,7.46,3.17),.25,IVORY,10,end=.20)
    s.bones["Muzzle"]=((0,-12,1.3),"Hull")
    s.screw(11.25,-.61,.58)
