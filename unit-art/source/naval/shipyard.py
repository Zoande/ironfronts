"""Blender construction primitives. Coordinates are X across deck, -Y towards the bow."""
import math
from math import cos, sin, tau

from mathutils import Vector

STEEL, BLACK, GLASS, IVORY, CANVAS, WOOD, PAINT = 4, 8, 10, 11, 12, 3, 15
BRASS, RED = 9, 5


class Ship:
    def __init__(self, lod):
        self.lod = lod
        self.points = []
        self.faces = []
        self.tiles = []
        self.groups = {}
        self.bones = {"Hull": ((0, 0, 0), None)}
        self.group = "Hull"

    def part(self, points, faces, tiles):
        start = len(self.points)
        self.points.extend(points)
        self.groups.setdefault(self.group, []).extend(range(start, len(self.points)))
        for face, tile in zip(faces, tiles):
            self.faces.append(tuple(i + start for i in face))
            self.tiles.append(tile)

    def skin(self, rows, side, top=None):
        """Loft equally sized, counterclockwise rings, painting each strake separately."""
        n = len(rows[0])
        faces = [tuple(reversed(range(n)))]
        tiles = [side if isinstance(side, int) else side[0]]
        for j in range(len(rows) - 1):
            for i in range(n):
                a, b = j*n+i, j*n+(i+1)%n
                faces.append((a, b, b+n, a+n))
                tiles.append(side if isinstance(side, int) else side[j])
        faces.append(tuple(range((len(rows)-1)*n, len(rows)*n)))
        tiles.append(tiles[-1] if top is None else top)
        self.part([p for row in rows for p in row], faces, tiles)

    def block(self, x, y, z, width, length, height, tile, bevel=0, top=None):
        w, l = width/2, length/2
        e = min(bevel, w*.8, l*.8)
        profile = [(-w,-l), (w,-l), (w,l), (-w,l)] if not e else [
            (-w+e,-l), (w-e,-l), (w,-l+e), (w,l-e),
            (w-e,l), (-w+e,l), (-w,l-e), (-w,-l+e)]
        self.skin([[(x+i,y+j,h) for i,j in profile] for h in (z,z+height)], tile, top)

    def pipe(self, a, b, radius, tile, n=8, end=None):
        a,b = Vector(a),Vector(b)
        axis=(b-a).normalized()
        u=axis.cross(Vector((0,0,1)) if abs(axis.z)<.9 else Vector((0,1,0))).normalized()
        v=axis.cross(u)
        self.skin([[p+r*(u*cos(tau*i/n)+v*sin(tau*i/n)) for i in range(n)]
                   for p,r in ((a,radius),(b,radius if end is None else end))],tile)

    def oval(self, x, y, rows, side, top, n):
        self.skin([[(x+w*cos(tau*i/n), y+shift+l*sin(tau*i/n), z)
                    for i in range(n)] for z,w,l,shift in rows], side, top)

    def screw(self, y, z, radius):
        self.bones["Screw"] = ((0,y,z),"Hull")
        if self.lod < 2:
            self.group = "Screw"
            self.pipe((0,y-.28,z),(0,y+.28,z),radius*.24,BRASS,8,end=radius*.11)
            for i in range(3):
                angle=tau*i/3
                blade=[(.10,-.1,-.05),(.58,-.34,-.14),(1,-.12,-.05),(.89,.22,.11),(.37,.23,.13)]
                points=[(radius*(r*cos(angle)-s*sin(angle)),y+d,
                         z+radius*(r*sin(angle)+s*cos(angle))) for r,s,d in blade]
                self.skin([points, [(x,y+.035,z) for x,y,z in points]], BRASS)
            self.group="Hull"

    def flag(self,x,y,z,size):
        self.bones["Ensign"]=((x,y,z),"Hull")
        self.group="Ensign"
        rows=[(0,0),(.38,.09),(.70,-.06),(1,.02)]
        pts=[(x+size*w,y+size*t,z+size*(h-.10*t)) for t,w in rows for h in (0,-.45)]
        self.part(pts,[(i,i+1,i+3,i+2) for i in (0,2,4)],[PAINT,IVORY,PAINT])
        self.group="Hull"


def surface_hull(s, stations, sheer, layers, colors, top, wells=()):
    # Stations run bow to stern. Start on starboard and return down port.
    outline=[(w,y) for y,w in stations]+[(-w,y) for y,w in reversed(stations)]
    rows=[[(x*beam,y*length,z+rise*sheer(y)) for x,y in outline]
          for z,beam,length,rise in layers]
    s.skin(rows,colors,top)
    # A single nonplanar n-gon cuts through the hold when the bow has sheer.
    # Lay deck planks between transverse stations, leaving the hatch apertures open.
    s.faces.pop()
    s.tiles.pop()
    edges=sorted({y for y,w in stations} | {edge for a,b,w in wells for edge in (a,b)})
    for a,b in zip(edges,edges[1:]):
        mid=(a+b)*.5
        (y1,w1),(y2,w2)=next((u,v) for u,v in zip(stations,stations[1:]) if u[0]<=mid<=v[0])
        wa=w1+(w2-w1)*(a-y1)/(y2-y1)
        wb=w1+(w2-w1)*(b-y1)/(y2-y1)
        hatch=next((w for low,high,w in wells if low<mid<high),0)
        strips=[(-wa,wa,-wb,wb)] if not hatch else [(-wa,-hatch,-wb,-hatch),(hatch,wa,hatch,wb)]
        height,beam,length,rise=layers[-1]
        for left,right,left_b,right_b in strips:
            za,zb=height+rise*sheer(a),height+rise*sheer(b)
            s.part([(left*beam,a*length,za),(right*beam,a*length,za),
                    (right_b*beam,b*length,zb),(left_b*beam,b*length,zb)],[(0,1,2,3)],[top])


def boat(s,x,y,z,length):
    n=12 if s.lod==0 else 8
    s.oval(x,y,[(z,.12,length*.32,0),(z+.30,.40,length*.50,0),
                (z+.37,.38,length*.50,0),(z+.34,.29,length*.42,0)],
           [WOOD,IVORY,IVORY],CANVAS,n)
    if s.lod==0:
        for dy in (-.26,.26):
            s.block(x,y+dy*length,z+.35,.65,.075,.035,STEEL)


def funnel(s,x,y,z,width,height):
    n=(16,10,6)[s.lod]
    s.oval(x,y,[(z+h*height,width*w,width*1.35*w,h*.34) for h,w in
                [(0,1.05),(.13,1.05),(.14,.93),(.68,.93),(.76,.93),(.94,.93),(1,1)]],
           [STEEL,STEEL,CANVAS,PAINT,BLACK,BLACK],BLACK,n)
    if s.lod==0:
        s.oval(x,y+.34,[(z+height,.72*width,.99*width,0),
                         (z+height+.07,.72*width,.99*width,0)],STEEL,BLACK,n)
