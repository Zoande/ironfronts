"""Surfaced patrol submarine: rounded pressure hull, narrow casing, a single forward sail."""
from math import cos, sin, tau
from shipyard import BLACK, GLASS, STEEL, surface_hull


def build(s):
    lod=s.lod
    stations=[(-14.65,.075,.16,.03),(-14.18,.52,.62,.03),(-12.72,1.04,.92,.01),
              (-10.0,1.38,1.12,-.08),(-5.65,1.56,1.19,-.12),(2.62,1.60,1.19,-.12),
              (7.5,1.45,1.07,-.12),(10.5,1.08,.87,-.16),(12.9,.58,.54,-.22),
              (14.2,.18,.26,-.27),(14.6,.06,.10,-.27)]
    if lod==2:
        stations=[stations[i] for i in (0,2,4,5,7,9)]
    n=(24,14,6)[lod]
    rows=[[(rx*cos(tau*i/n),y,center-rz*sin(tau*i/n)) for i in range(n)]
          for y,rx,rz,center in stations]
    first=len(s.tiles)
    s.skin(rows,STEEL,STEEL)
    # Two coats meet along the flank. Keep a continuous lighter upper highlight.
    for j in range(len(rows)-1):
        for i in range(n):
            angle=tau*(i+.5)/n
            s.tiles[first+1+j*n+i]=4 if sin(angle)<-.28 else (10 if sin(angle)<.18 else BLACK)
    deck=[(-13.1,.10),(-11.0,.48),(-7.3,.81),(4.85,.85),(8.64,.63),(11.7,.23)]
    surface_hull(s,deck,lambda y:0,[(.57,1.10,1,0),(1.06,1,1,0)],STEEL,14)
    # Elliptical sail foot sweeps into an overhung, open bridge cockpit.
    ns=(20,12,6)[lod]
    if lod==2:
        s.oval(0,-1.43,[(.95,.87,2.50,0),(2.44,.65,1.87,.14),(2.95,.54,1.27,0)],
               [GLASS,STEEL],BLACK,5)
    else:
        s.oval(0,-1.43,[(.95,.87,2.50,0),(1.32,.82,2.30,.04),(2.48,.65,1.87,.14)],
           [4,10],STEEL,ns)
        s.oval(0,-1.61,[(2.44,.60,1.55,0),(2.86,.68,1.43,-.11),(2.95,.54,1.27,-.11)],
           [STEEL,12],BLACK,ns)
    if lod<2:
        # Distinct bends make the paired periscopes readable at close tilt.
        for x,y,z in [(-.14,-1.95,4.14),(.20,-1.31,3.83)]:
            s.pipe((x,y,2.89),(x,y,z-.18),.084,12,8)
            s.pipe((x,y,z-.20),(x,y-.16,z),.086,STEEL,8)
        for side in (-1,1):
            # Forward diving planes, with thin foil edges.
            profile=[(.83,-8.60,.14),(2.59,-8.12,.10),(2.64,-7.60,.07),(1.00,-7.54,.12)]
            points=[(side*x,y,z+dz) for dz in (-.08,.08) for x,y,z in profile]
            s.part(points,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],[STEEL]*6)
        for y in (-7.66,4.72):
            s.pipe((0,y,1.06),(0,y,1.13),.44,12,12)
    # One low vertical tail fin rising through the surface.
    fin=[(11.9,-.08),(13.51,1.04),(14.08,1.02),(13.94,-.32)]
    s.skin([[(x,y,z) for y,z in fin] for x in (-.10,.10)],STEEL)
    if lod==0:
        for side in (-1,1):
            # Limber holes follow the upper casing rather than standing above it.
            for j in range(25):
                y=-10.64+j*.77
                (a,wa),(b,wb)=next((a,b) for a,b in zip(deck,deck[1:]) if a[0]<=y<=b[0])
                x=side*(wa+(wb-wa)*(y-a)/(b-a))*1.033
                s.block(x,y,.85,.047,.43,.105,BLACK,.019)
            for y in (-2.70,-2.36,-2.02):
                s.block(side*.658,y,2.62,.04,.16,.10,GLASS)
            s.pipe((side*.47,-.68,2.94),(side*.53,.10,3.02),.033,12,6)
            for y in (-.68,-.31,.10):
                s.pipe((side*.50,y,2.63),(side*.50,y,3.02),.033,12,6)
        for y in (-7.66,4.72):
            s.block(0,y,1.13,.37,.075,.055,STEEL)
        for i in range(8):
            s.block(0,1.26+i*.29,1.066,.79,.095,.026,STEEL)
        # Small paired identification bands on the crown of the bow.
        for y in (-10.68,-10.28):
            s.block(0,y,1.065,.76,.14,.014,12)
    s.bones["Muzzle"]=((0,-14.53,.1),"Hull")
    s.screw(14.03,-.39,.59)
