"""Indexed, rigid-weighted airframe surfaces. Blender forward is -Y, up is +Z."""
from math import cos, sin, tau
from mathutils import Vector

OLIVE, KHAKI, OXIDE, METAL = 0, 1, 3, 4
GREEN, RUBBER, DARK, OCHRE = 6, 7, 8, 9
GLASS, CREAM, LINEN, SEAM, BADGE = 10, 11, 12, 14, 15


class Surface:
    def __init__(self, lod):
        self.lod = lod
        self.vertices = []
        self.faces = []
        self.tiles = []
        self.smooth = []
        self.weights = {}
        self.pivots = {"Airframe": (0, 0, 0)}
        self.group = "Airframe"
        self.axes = {}

    def part(self, points, faces, tiles, smooth=False):
        first = len(self.vertices)
        self.vertices.extend(points)
        self.weights.setdefault(self.group, []).extend(range(first, len(self.vertices)))
        for face, tile in zip(faces, tiles, strict=True):
            self.faces.append(tuple(first+i for i in face))
            self.tiles.append(tile)
            self.smooth.append(smooth)

    def loft(self, rows, paint, smooth=False):
        """Oriented rings with flat caps. paint selects each strip and panel."""
        n = len(rows[0])
        points = [Vector(p) for row in rows for p in row]
        direction = sum((Vector(b)-Vector(a) for a,b in zip(rows[0],rows[-1])), Vector())
        center = sum(points[:n], Vector()) / n
        normal = sum(((points[i]-center).cross(points[(i+1)%n]-center) for i in range(n)),Vector())
        reverse = normal.dot(direction) < 0
        faces = [tuple(reversed(range(n)))]
        tiles = [paint(0,0) if callable(paint) else paint]
        for j in range(len(rows)-1):
            for i in range(n):
                a, b = j*n+i, j*n+(i+1)%n
                faces.append((a,b,b+n,a+n))
                tiles.append(paint(j,i) if callable(paint) else paint)
        faces.append(tuple(range(len(points)-n,len(points))))
        tiles.append(tiles[-1])
        if reverse:
            faces = [tuple(reversed(f)) for f in faces]
        start=len(self.faces)
        self.part(points,faces,tiles,smooth)
        self.smooth[start]=self.smooth[-1]=False

    def body(self, x, stations, n, paint, smooth=True):
        # y, half beam, half depth, centerline height
        self.loft([[(x+w*cos(tau*i/n), y, z+h*sin(tau*i/n)) for i in range(n)]
                   for y,w,h,z in stations], paint, smooth)

    def tube(self, a, b, r, tile, n=6, tip=None):
        a,b = Vector(a),Vector(b)
        axis=(b-a).normalized()
        u=axis.cross(Vector((0,0,1)) if abs(axis.z)<.90 else Vector((0,1,0))).normalized()
        v=axis.cross(u)
        self.loft([[p+rad*(u*cos(tau*i/n)+v*sin(tau*i/n)) for i in range(n)]
                   for p,rad in ((a,r),(b,r if tip is None else tip))],tile,True)

    def patch(self, points, tile):
        self.part(points,[tuple(range(len(points)))],[tile])


def wing(s, stations, sign, paint, underside, detail, hinge, moving_from):
    # The aft edge is a separate closed surface from the hinge outwards.
    section = ([(0,0),(.07,.67),(.27,1),(.62,.67),(.82,.40),(1,0),(.46,-.35),(.095,-.34)]
               if detail==0 else [(0,0),(.26,1),(.78,.45),(1,0),(.24,-.35)] if detail==1
               else [(0,0),(.31,1),(1,0)])
    def build(rows,profile,first):
        pts=[[(sign*x,a+(b-a)*t,z+h*height) for t,height in profile] for x,a,b,z,h in rows]
        def tile(j,i):
            a=profile[i]; b=profile[(i+1)%len(profile)]
            return underside if (a[1]+b[1])*.5<0 else paint(j+first,i)
        s.loft(pts,tile)
    if detail==2:
        build(stations,section,0)
        return
    def clip(keep_front):
        poly=[]
        for i,b in enumerate(section):
            a=section[i-1]
            inside_a=(a[0]<.74)==keep_front
            inside_b=(b[0]<.74)==keep_front
            if inside_a!=inside_b:
                t=(.74-a[0])/(b[0]-a[0])
                poly.append((.74,a[1]+(b[1]-a[1])*t))
            if inside_b:
                poly.append(b)
        return poly
    start=next(i for i,row in enumerate(stations) if row[0]>=moving_from)
    if start:
        build(stations[:start+1],section,0)
    build(stations[start:],clip(True),start)
    s.group=hinge
    build(stations[start:],clip(False),start)
    s.group="Airframe"


def control_axis(s,key,sign,a,b):
    def point(row):
        x,le,te,z,h=row
        return Vector((sign*x,le+.74*(te-le),z+.16*h))
    s.pivots[key]=point(a)
    s.axes[key]=(point(b)-point(a)).normalized()


def fin(s, x, profile, half_width, tile):
    # A thin, convex cloth-covered fin. Its bevel catches light from above.
    cy=sum(y for y,z in profile)/len(profile)
    cz=sum(z for y,z in profile)/len(profile)
    rows=[[(x+w,cy+(y-cy)*scale,cz+(z-cz)*scale) for y,z in profile]
          for w,scale in [(-half_width,.93),(0,1),(half_width,.93)]]
    if s.lod==2:
        rows=[rows[0],rows[-1]]
    s.loft(rows,tile)


def greenhouse(s, x, stations, pane):
    # Upper half-ellipses joined at the sill, with structural bows and alternating facets.
    n=(8,6,4)[s.lod]
    rows=[[(x+w*cos(i*tau/(2*n)),y,base+h*sin(i*tau/(2*n))) for i in range(n+1)]
          for y,w,h,base in stations]
    s.loft(rows,lambda j,i: METAL if i==n else pane(j,i,n))
    if s.lod==0:
        for j in range(1,len(rows)-1):
            for a,b in zip(rows[j],rows[j][1:]):
                s.tube(a,b,.027,LINEN,4)
        for i in (1,n//2,n-1):
            for a,b in zip(rows,rows[1:]):
                s.tube(a[i],b[i],.023,LINEN,4)
