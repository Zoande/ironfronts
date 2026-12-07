"""Upper body for the level 1–3 utility car. Coordinates are Blender Z-up, nose along -Y."""
bone='Hull'
# Cross sections give the truck a high beltline, broad rear compartment and sloped bonnet.
def profile_body(sections,tile):
    rows=[]
    for y,bottom,top,wlow,ww,wroof,belt in sections:
        rows.append([(-wlow,y,bottom),(wlow,y,bottom),(ww,y,belt),(wroof,y,top),(-wroof,y,top),(-ww,y,belt)])
    rings(rows,tile)
box((0,.03,.681),(1.36,3.8,.192),8)
profile_body([(-2.16,.74,1.30,.53,.80,.76,1.12),(-1.88,.70,1.356,.65,.82,.79,1.13),(-.72,.66,1.525,.67,.87,.79,1.14),
              (1.80,.70,1.53,.67,.87,.79,1.14),(1.99,.80,1.52,.62,.80,.75,1.12)],12)
# Cab faces have a common slope at the windshield and in the door plane.
shape([(1.50,.824,-.784,1.956,.090,.08),(2.085,.711,-.376,1.837,.087,.07),(2.136,.671,-.317,1.791,.08,.07)],12,1)
if lod<2:
    def wind(x,z,off):return (x,-.784+(z-1.50)*.408/.585-off,z)
    for s in [-1,1]:
        xc=s*.329
        for width,z1,z2,gap,t in [(.607,1.591,2.032,.012,8),(.536,1.631,1.991,.017,10)]:
            panel([wind(xc+q*width/2,z,gap) for q,z in [(-1,z1),(1,z1),(1,z2),(-1,z2)]],t)
        if lod==0:
            rod(wind(xc-.201,1.65,.029),wind(xc+.144,1.75,.029),.011,4,6)
    for s in [-1,1]:
        def door(y,z,off):
            w=.824-(z-1.50)*.113/.585 if z>=1.50 else .87-(z-1.14)*.046/.36
            return (s*(w+off),y,z)
        for yc in [-.02,.96]:
            poly=[(yc-.431,1.104),(yc+.406,1.104),(yc+.406,2.009),(yc-.263,2.009),(yc-.431,1.749)]
            panel([door(y,z,.012) for y,z in poly],1)
            panel([door(yc+(y-yc)*.925,1.57+(z-1.57)*.945,.020) for y,z in poly],12)
            for scale,off,tile in [(1,.031,8),(.78,.038,10)]:
                window=[(-.292,-.116),(.274,-.116),(.274,.134),(.183,.166),(-.187,.166),(-.292,.059)]
                panel([door(yc+dy*scale,1.797+dz*scale,off) for dy,dz in window],tile)
            if lod==0:
                rod(door(yc+.21,1.525,.046),door(yc+.311,1.525,.046),.022,8,7)
                for z in [1.272,1.555]:
                    rod(door(yc-.376,z,.043),door(yc-.376,z+.084,.043),.021,1,7)
        # Trapezoidal mudguards expose the tire silhouette below the front and rear wings.
        for center in [-1.40,1.31]:
            rows=[]
            for dy,z in [(-.71,.82),(-.60,1.12),(-.402,1.235),(.37,1.235),(.59,1.110),(.70,.83)]:
                rows.append([(s*.755,center+dy,z),(s*1.126,center+dy,z),(s*1.126,center+dy,z-.067),(s*.755,center+dy,z-.067)])
            rings(rows,12)
        box((s*.919,-.02,.657),(.31,1.17,.094),4)
        if lod==0:
            for y in [-.34,.32]:box((s*.83,y,.71),(.19,.084,.093),1)
            for y in [-.36,-.14,.08,.30]:box((s*.99,y,.710),(.108,.026,.014),8)
    # A recessed dark grille and projecting bumper are readable above the road surface.
    box((0,-2.177,1.095),(.78,.055,.354),8)
    for z in [.957,1.037,1.117,1.197]:box((0,-2.21,z),(.729,.03,.028),4)
    for s in [-1,1]:
        box((s*.594,-2.177,1.14),(.31,.045,.171),4)
        box((s*.594,-2.207,1.14),(.236,.027,.112),11)
        if lod==0:
            for x in [-.085,.085]:box((s*.594+x,-2.226,1.14),(.017,.014,.134),8)
    box((0,-2.233,.756),(1.78,.142,.139),8)
    for s in [-1,1]:box((s*.53,-2.143,.781),(.085,.20,.106),4)
    # Hood shoulders, engine vents and flat access hatch on the unbroken roof.
    for s in [-1,1]:
        def hood(x,y,off):return (s*x,y,1.356+(y+1.88)*.169/1.16+off)
        for j in range(4):
            y=-1.24+j*.086
            panel([hood(x,yy,.008) for x,yy in [(.45,y),(.68,y),(.68,y+.038),(.45,y+.038)]],4)
    plate((0,.47,2.147),(.86,.95,.040),1)
    if lod==0:
        plate((0,.47,2.174),(.78,.86,.036),12)
        for s in [-1,1]:
            box((s*.64,.77,2.162),(.042,1.66,.049),1)
            for y in [.08,1.42]:box((s*.64,y,2.140),(.069,.085,.049),8)
            box((s*.50,-.276,2.183),(.198,.139,.118),4)
            box((s*.50,-.349,2.186),(.15,.009,.075),11)
            for j in range(2):
                panel([door(1.46+j*.134+dy,1.58+dz,.018) for dy,dz in [(0,0),(.077,0),(.167,.144),(.09,.144)]],15)
        # Both squared rear doors carry glazing and visible external hinges.
        for s in [-1,1]:
            for w,h,z,t in [(.57,.61,1.73,1),(.48,.228,1.82,8)]:
                panel([(s*.332+dx,1.956-(zz-1.5)*.119/.585+.008*(2 if t==8 else 1),zz) for dx,zz in [(-w/2,z-h/2),(w/2,z-h/2),(w/2,z+h/2),(-w/2,z+h/2)]],t)
            box((s*.68,2.006,1.085),(.14,.02,.065),2)
        box((0,2.023,.774),(1.67,.132,.096),8)
if lod==0:
    # Paired pressing lines break the large bonnet plane and point toward the grille.
    for s in [-1,1]:
        a=hood(.225,-1.85,.012);b=hood(.306,-1.04,.012)
        rod(a,b,.016,12,5)
        rod((s*.755,-2.14,.837),(s*.755,-2.19,1.016),.021,4,8)
        rod((s*.755,-2.19,1.016),(s*.715,-2.20,1.020),.021,4,8)
