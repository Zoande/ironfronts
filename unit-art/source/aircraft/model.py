"""Aircraft surface assembly and rigid propeller pivot placement."""
from math import cos, sin, tau
from geometry import (CREAM, DARK, GLASS, LINEN, METAL, RUBBER,
                      OCHRE, OXIDE, SEAM, Surface, control_axis, fin, greenhouse, wing)


def sample(stations, coord):
    for a,b in zip(stations,stations[1:]):
        if a[0]<=coord<=b[0]:
            t=(coord-a[0])/(b[0]-a[0])
            return tuple(left+(right-left)*t for left,right in zip(a[1:],b[1:]))
    raise ValueError(f"{coord} outside profile")


def wing_top(stations, x, y):
    le,te,z,h=sample(stations,abs(x))
    chord=min(1,max(0,(y-le)/(te-le)))
    height,=sample([(0,0),(.07,.67),(.27,1),(.62,.67),(.82,.40),(1,0)],chord)
    return z+h*height


def disk_mark(s, x, y, radius, stations):
    # A two-colour wing flash printed on the upper surface, following its camber.
    n=16 if s.lod==0 else 8
    for ring,tile,offset in [(1,CREAM,.021),(.71,METAL,.031),(.40,OXIDE,.040)]:
        def point(dx,dy):
            xx=x+dx*radius*ring
            yy=y+dy*radius*ring
            return (xx,yy,wing_top(stations,xx,yy)+offset)
        contour=[point(cos(tau*i/n),sin(tau*i/n)) for i in range(n)]
        s.part([point(0,0),*contour],[(0,i+1,(i+1)%n+1) for i in range(n)],[tile]*n)


def propeller(s, x, y, z, radius, blades, key):
    s.pivots[key]=(x,y,z)
    s.group=key
    for i in range(blades):
        angle=tau*(i+.10)/blades
        def p(r,w,depth):
            return (x+radius*(r*cos(angle)-w*sin(angle)),y+radius*depth,
                    z+radius*(r*sin(angle)+w*cos(angle)))
        if s.lod==2:
            s.patch([p(.08,-.020,0),p(.91,-.085,0),p(1,.045,0),p(.14,.060,0)],DARK)
        else:
            stations=[(.08,.02,.035),(.34,.08,.066),(.70,.10,.040),(.89,.078,.01),(1,.028,-.02)]
            if s.lod==1:
                stations=[stations[i] for i in (0,2,4)]
            rows=[]
            for r,w,sweep in stations:
                rows.append([p(r,sweep-w,0),p(r,sweep,-.026),p(r,sweep+w,.03)])
            s.loft(rows,lambda j,k: OCHRE if j==len(rows)-2 and s.lod==0 else DARK)
    s.group="Airframe"


def engine(s, params, index, fighter, paint):
    x,y,z,r,blade_radius,blades=params
    if not fighter:
        length=r*6.05
        profile=[(0,.84,.83),(.07,1,1),(.18,1.04,1.02),(.32,.98,.98),
                 (.47,.94,.87),(.69,.73,.71),(.87,.41,.42),(1,.11,.15)]
        if s.lod==1: profile=[profile[i] for i in (0,1,3,5,7)]
        if s.lod==2: profile=[profile[i] for i in (0,2,7)]
        rows=[(y+t*length,r*w,r*h,z-.14*t) for t,w,h in profile]
        sides=(14,8,5)[s.lod]
        s.body(x,rows,sides,lambda j,i: METAL if j==0 else (SEAM if j==1 else paint))
        if s.lod==0:
            # Front cowling lip and dark inset radial face.
            s.body(x,[(y-.035,r*.79,r*.78,z),(y+.040,r*.91,r*.90,z)],14,METAL)
            for i in range(9):
                a=tau*i/9
                s.tube((x+.29*r*cos(a),y-.058,z+.29*r*sin(a)),
                       (x+.68*r*cos(a),y-.058,z+.68*r*sin(a)),.067,METAL,5)
            for side in (-1,1):
                for i in range(3):
                    cy=y+length*(.27+i*.049)
                    s.tube((x+side*.91*r,cy,z+.10*r),(x+side*1.07*r,cy+.14,z+.12*r),.092,DARK,5)
    spinner=r*(.86 if fighter else .51)
    nose=[(y-.83*spinner,.045,.045,z),(y-.61*spinner,spinner*.58,spinner*.58,z),
          (y-.20*spinner,spinner,spinner,z),(y+.03,spinner,spinner,z)]
    if s.lod==2:
        nose=[nose[0],nose[-1]]
    s.body(x,nose,(14,8,4)[s.lod],lambda j,i: OCHRE if fighter else LINEN)
    propeller(s,x,y-.12*spinner,z,blade_radius,blades,f"Propeller.{index+1}")


def assemble(name,d,lod):
    s=Surface(lod)
    fighter=name=="light-fighter"
    medium=name=="medium-bomber"
    heavy=name=="heavy-bomber"
    all_rows=d["body"]
    body=all_rows
    if lod==1: body=[row for i,row in enumerate(body) if i!=len(body)-2]
    if lod==2: body=[body[i] for i in (0,2,4,len(body)-3,len(body)-1)]
    band=2.55 if fighter else (3.85 if medium else 6.05)
    band_width=.24 if fighter else (.33 if medium else .48)
    if lod<2:
        for y in (band,band+band_width):
            body=[*body,(y,*sample(all_rows,y))]
        body=sorted(body)
    n=(16,10,5)[lod]
    def paint(j,i):
        y=(body[j][0]+body[j+1][0])*.5
        height=sin(tau*(i+.5)/n)
        if not fighter and y<all_rows[2][0]+.35 and height>-.65:
            return GLASS
        if lod<2 and band<y<band+band_width:
            return LINEN if height<-.38 else CREAM
        if height<-.38:
            return d["belly"]
        return d["paint"]
    s.body(0,body,n,paint)
    if not fighter and lod==0:
        # Longitudinal mullions and hoop frames on the glazed nose cone.
        for j in (1,2):
            y,w,h,z=body[j]
            for i in (*range(0,n//2),n-2,n-1):
                a=tau*i/n;b=tau*(i+1)/n
                s.tube((w*cos(a),y,z+h*sin(a)),(w*cos(b),y,z+h*sin(b)),.026,LINEN,4)
        for i in (0,2,4,6,8):
            a=tau*i/n
            for row,next_row in zip(body[:2],body[1:3]):
                y,w,h,z=row
                yy,ww,hh,zz=next_row
                s.tube((w*cos(a),y,z+h*sin(a)),(ww*cos(a),yy,zz+hh*sin(a)),.025,LINEN,4)

    canopy=d["canopy"]
    if lod==2: canopy=[canopy[i] for i in (0,2,-1)]
    greenhouse(s,0,canopy,lambda j,i,n: METAL if i in (0,n-1) else GLASS)
    for sign in (-1,1):
        wing_rows=d["wing"]
        if lod==1: wing_rows=[wing_rows[i] for i in (0,2,4,6,8)]
        if lod==2: wing_rows=[wing_rows[i] for i in (0,4,8)]
        def top(j,i):
            if fighter and ((lod==0 and j==4) or (lod==1 and j==2)):
                return CREAM
            if (j in (2,5,6) and lod==0) or (lod==1 and j==1):
                return d["secondary"]
            return d["paint"]
        side="R" if sign==1 else "L"
        aileron="Aileron."+side
        elevator="Elevator."+side
        control_axis(s,aileron,sign,d["wing"][4],d["wing"][-1])
        control_axis(s,elevator,sign,d["tail"][0],d["tail"][-1])
        wing(s,wing_rows,sign,top,d["belly"],lod,aileron,d["wing"][4][0])
        tail=d["tail"] if lod<2 else [d["tail"][0],d["tail"][-1]]
        wing(s,tail,sign,lambda j,i: d["paint"],d["belly"],lod,elevator,tail[0][0])
        if lod==0:
            # A dark painted crease translates the real hinge line to a small map silhouette.
            for a,b in zip(wing_rows[4:-1],wing_rows[5:]):
                def hinge(section,t):
                    x,le,te,z,h=section
                    return (sign*x,le+(te-le)*t,z+h*(.67-(t-.62)*1.35)+.007)
                s.patch([hinge(a,.724),hinge(b,.724),hinge(b,.739),hinge(a,.739)],SEAM)
            x=sign*d["mark"]
            a,b,_,_=sample(wing_rows,abs(x))
            disk_mark(s,x,a+.41*(b-a),d["span"]*.039,wing_rows)
        if fighter and lod==0:
            for j in range(6):
                y=-3.48+.18*j
                w,h,z=sample(all_rows,y)
                s.tube((sign*w*.89,y,z+.38*h),(sign*w*1.05,y+.115,z+.34*h),.083,METAL,6)
        if not fighter and lod==0:
            # Cabin windows and one aft service hatch, set directly onto the curved skin.
            for j in range(4 if medium else 6):
                y=(.38 if medium else -.15)+j*(.61 if medium else .73)
                def side(dy,angle):
                    w,h,z=sample(all_rows,y+dy)
                    return (sign*(w*cos(angle)+.016),y+dy,z+h*sin(angle))
                s.patch([side(-.16,.22),side(.16,.22),side(.16,.53),side(-.16,.53)],GLASS)
    for x,outline,width in d["fins"]:
        if lod==2:
            outline=[outline[i] for i in ((0,2,4,6) if heavy else (0,2,3,-1))]
        fin(s,x,outline,width,d["paint"])
        if lod==0:
            # Painted rudder flash on both sides, kept inside the fin outline.
            cy=sum(y for y,z in outline)/len(outline)
            cz=sum(z for y,z in outline)/len(outline)
            size=.38 if fighter else .58
            for side in (-1,1):
                xx=x+side*(width+.005)
                for k,ink in enumerate((CREAM,OXIDE)):
                    yy=cy+size*(.40*k-.52)
                    s.patch([(xx,yy,cz),(xx,yy+size*.35,cz),(xx,yy+size*.35,cz+size*.73),(xx,yy,cz+size*.73)],ink)
    for idx,params in enumerate(d["engines"]):
        engine(s,params,idx,fighter,d["paint"])
    if heavy and lod<2:
        # A low navigator's astrodome breaks the long dorsal line behind the cockpit.
        rings=[(1.48,.10,.10,1.35),(1.72,.41,.38,1.36),(2.05,.44,.44,1.34),(2.43,.30,.31,1.30),(2.57,.08,.07,1.28)]
        greenhouse(s,0,rings,lambda j,i,n: METAL if i in (0,n-1) else GLASS)
    if fighter and lod==0:
        # Ventral radiator fairing with a dark open intake face.
        s.body(0,[(-1.85,.29,.145,-.51),(-1.65,.43,.22,-.57),(-.38,.36,.19,-.53),(.12,.16,.07,-.45)],
               10,lambda j,i: DARK if j==0 else METAL)
    if name in ("light-fighter","medium-bomber","heavy-bomber"):
        # A single retractable gear group lets the campaign lower the rig into its parked pose.
        clearance = {"light-fighter":1.55,"medium-bomber":1.98,"heavy-bomber":2.35}[name]
        wheel = clearance*.18
        s.pivots["Undercarriage"]=(0,0,0)
        s.group="Undercarriage"
        main_x = d["span"]*.12
        for x,y,r in [(-main_x,.30,wheel),(main_x,.30,wheel),(0,d["body"][2][0]*.78,wheel*.76)]:
            axle=(x,y,-clearance+r)
            s.tube((x*.86,y+.15,-.15),axle,.074 if fighter else .11,METAL,(8,6,4)[lod])
            s.tube((x-r*.34,y,axle[2]),(x+r*.34,y,axle[2]),r,RUBBER,(14,9,6)[lod])
            if lod==0:
                s.tube((x-r*.36,y,axle[2]),(x+r*.36,y,axle[2]),r*.49,METAL,9)
    return s
