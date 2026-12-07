"""Original Ironfronts ground miniatures. The nose points down Blender Y."""
from math import sin,cos,pi,tau
from mathutils import Vector
from geometry import Surface, OLIVE,KHAKI,METAL,GREEN,RUBBER,DARK,CREAM,LINEN,SEAM,BADGE

class Model(Surface):
    def __init__(self,lod):
        super().__init__(lod)
        self.group='Root';self.pivots={'Root':(0,0,0)};self.parents={};self.pads=[];self.wheels={}
    def joint(self,name,pos,parent='Root'):
        self.pivots[name]=pos;self.parents[name]=parent;self.group=name
    def box(self,c,size,tile):
        x,y,z=c;w,l,h=[a/2 for a in size]
        self.loft([[(x-w,y-l,k),(x+w,y-l,k),(x+w,y+l,k),(x-w,y+l,k)] for k in (z-h,z+h)],tile)
    def plate(self,sections,tile,x=0):
        self.loft([[(x+a,y,z) for a,y in [(-w+b,f),(w-b,f),(w,f+d),(w,r-d),(w-b,r),(-w+b,r),(-w,r-d),(-w,f+d)]]
                   for z,w,f,r,b,d in sections],tile)
    def bar(self,a,b,width,height,tile):
        a,b=Vector(a),Vector(b);axis=(b-a).normalized()
        u=axis.cross(Vector((0,0,1))).normalized()*width/2;v=u.cross(axis).normalized()*height/2
        self.loft([[p-u-v,p+u-v,p+u+v,p-u+v] for p in (a,b)],tile)

# track-center separation, straight run half-length, end radius, track width, road wheels,
# road-wheel revolutions / full belt travel, hull roof, turret position
SPECS={
    'light-tank':(.80,1.13,.39,.33,4,3,1.15,-.38),
    'medium-tank':(1.05,1.43,.47,.47,5,4,1.43,-.14),
    'heavy-tank':(1.28,1.75,.54,.60,6,5,1.64,.04),
}

def beltpos(s,d):
    l,r=s.run,s.radius;d%=s.length
    if d<2*l:return (-l+d,r,0)
    d-=2*l
    if d<pi*r:
        a=d/r;return (l+r*sin(a),r*cos(a),-a)
    d-=pi*r
    if d<2*l:return (l-d,-r,-pi)
    a=(d-2*l)/r;return (-l-r*sin(a),-r*cos(a),-pi-a)

def tank(name,lod):
    s=Model(lod);x,l,r,tw,n,rev,roof,ty=SPECS[name];s.run=l;s.radius=r;s.length=4*l+tau*r;s.rev=rev
    light=name=='light-tank';heavy=name=='heavy-tank';cz=r+.060;f=l+r
    s.joint('Hull',(0,0,.62));s.plate([(.32,x*.69,-f*.85,f*.84,.11,.21),
        (.57,x*.89,-f*.97,f*.93,.12,.17),(roof-.14,x+.045,-f*.91,f*.93,.13,.22),
        (roof,x-.070,-f*.72,f*.83,.14,.21)],OLIVE if light else GREEN)
    for sign in (-1,1):
        cx=sign*x
        # Hollow continuous track with top/bottom runs and two curved ends.
        path=[beltpos(s,d) for d in [0,2*l]+[2*l+pi*r*i/(8 if lod==0 else 4) for i in range(1,(8 if lod==0 else 4)+1)]+[4*l+pi*r]+[4*l+pi*r+pi*r*i/(8 if lod==0 else 4) for i in range(1,(8 if lod==0 else 4))]]
        rows=[]
        for y,h,a in path:
            ny,nz=-sin(a),cos(a)
            rows.append([(cx+dx,y+ny*th,cz+h+nz*th) for dx,th in [(-tw/2,-.038),(tw/2,-.038),(tw/2,.016),(-tw/2,.016)]])
        verts=sum(rows,[]);faces=[(4*j+i,4*j+(i+1)%4,4*((j+1)%len(rows))+(i+1)%4,4*((j+1)%len(rows))+i) for j in range(len(rows)) for i in range(4)]
        s.group='Root';s.part(verts,faces,[RUBBER]*len(faces))
        s.group='Hull'
        s.box((cx,0,cz+r+.071),(tw+.082,l*2+.25,.077),OLIVE)
        if lod<2:
            for yy in (-l*.72,l*.72):
                s.box((cx,yy,cz+r+.124),(tw*.90,.44 if light else .68,.09),KHAKI)
        wr=s.length/(tau*rev)
        if lod<2:
            for j in range(n):
                y=-l+(2*l)*j/(n-1);z=wr+.065
                key=f'Road.{j}';s.joint(key,(0,y,z));s.wheels[key]=rev
                face=cx+sign*tw*.47
                s.tube((cx-sign*tw*.38,y,z),(face,y,z),wr,RUBBER,18 if not lod else 9)
                s.tube((face,y,z),(face+sign*.027,y,z),wr*.82,OLIVE,16 if not lod else 8)
                if not lod:
                    s.tube((face+sign*.025,y,z),(face+sign*.067,y,z),wr*.32,METAL,10)
                    for k in range(5):
                        a=tau*k/5;cy=y+wr*.58*cos(a);ch=z+wr*.58*sin(a)
                        s.tube((face+sign*.028,cy,ch),(face+sign*.042,cy,ch),wr*.083,SEAM,6)
        else:
            s.group='Root';s.box((cx,0,cz),(tw*.85,2*l,.42),SEAM)
        s.group='Hull'
        if heavy:
            # Segmented cheek plates along the upper track edge give the heavy its squared outline.
            for j in range(4 if lod<2 else 1):
                count=4 if lod<2 else 1;L=2*l/count;y=-l+L*(j+.5);xx=cx+sign*(tw*.5+.018)
                poly=[(y-L*.48,cz+r+.04),(y+L*.48,cz+r+.04),(y+L*.48,cz+.14),(y+L*.32,cz+.06),(y-L*.48,cz+.09)]
                s.loft([[(xx+sign*d,py,pz) for py,pz in poly] for d in (0,.055)],KHAKI)
    if lod<2:
        # The land renderer shares the near joint palette with every LOD.
        # Keep identical pivots and spacing. Mid shoes need only their raised outer face.
        count=[24,30,36][list(SPECS).index(name)]
        for j in range(count):
            dist=s.length*j/count;y,h,a=beltpos(s,dist);key=f'Shoe.{j:02}';s.joint(key,(0,y,h+cz));s.pads.append((key,dist,a))
            for sign in [-1,1]:
                tr=Vector((0,cos(a),sin(a)));nr=Vector((0,-sin(a),cos(a)));center=Vector((sign*x,y,cz+h))
                coords=[center+Vector((dx,0,0))+tr*dy+nr*dz for dz in [.012,.048] for dx,dy in [(-tw*.515,-.042),(tw*.515,-.042),(tw*.515,.042),(-tw*.515,.042)]]
                if lod==1:
                    s.patch(coords[4:],METAL)
                else:
                    s.part(coords,[(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],[METAL]*5)
    s.group='Hull'
    if lod<2:
        # Distinct rear deck, two grille fields and hinged access panels.
        for sign in [-1,1]:
            cx=sign*x*.49;yy=f*.56;W=x*.62;L=.37 if light else .58
            s.box((cx,yy,roof+.017),(W,L,.032),DARK)
            for j in range(5 if lod==0 else 3):
                cnt=5 if lod==0 else 3;s.box((cx,yy-L*.46+L*.92*j/(cnt-1),roof+.043),(W*.96,.045,.032),SEAM)
            if not lod:
                s.tube((sign*x*.48,f*.83,roof-.09),(sign*x*.48,f*.96,roof-.09),.075,METAL,10)
                # Recessed road lamps at the prow.
                y=-f*.82;z=roof-.038
                s.tube((sign*x*.68,y+.087,z),(sign*x*.68,y-.059,z),.075,SEAM,10)
                s.tube((sign*x*.68,y-.059,z),(sign*x*.68,y-.064,z),.056,LINEN,10)
    if lod<2:
        # Keep the deck fittings large enough to catch light from the map camera.
        if light:
            y=f*.78;z=roof+.12
            s.tube((-.50,y,z),(.50,y,z),.106,KHAKI,10)
            for bx in (-.31,.31):
                s.tube((bx-.032,y,z),(bx+.032,y,z),.114,SEAM,10)
        else:
            dx=-.44*x;dy=-f*(.57 if heavy else .61)
            s.plate([(roof, .25, dy-.21,dy+.17,.045,.045),
                     (roof+.13,.20,dy-.11,dy+.14,.035,.035)],OLIVE,x=dx)
            s.box((dx,dy-.127,roof+.093),(.31,.045,.038),DARK)
            if heavy:
                # A pair of wide deck hatches and diagonal markings break up the broad glacis.
                for side in (-1,1):
                    bx=side*x*.74
                    s.box((bx,f*.72,roof+.047),(.32,.43,.08),KHAKI)
                    s.box((bx,f*.72,roof+.093),(.21,.036,.022),METAL)
                for k in range(2):
                    xx=.25+k*.15
                    s.patch([(xx,-f*.70,roof+.005),(xx+.07,-f*.70,roof+.005),
                             (xx+.25,-f*.49,roof+.005),(xx+.18,-f*.49,roof+.005)],LINEN)
    s.joint('Turret',(0,ty,roof),'Hull')
    w=x*(.65 if light else .79 if not heavy else .84)
    front=ty-(.49 if light else .67 if not heavy else .82);rear=ty+(.53 if light else .89 if not heavy else 1.18)
    bottom=roof+.055;top=bottom+(.43 if light else .56 if not heavy else .69)
    s.tube((0,ty,roof),(0,ty,bottom+.025),w*.86,DARK,16 if lod<2 else 8)
    s.plate([(bottom,w*.91,front+.037,rear-.056,w*.26,.16),(bottom+.095,w,front,rear,w*(.28 if not heavy else .13),.18),
             (top,w*(.73 if light else .84 if not heavy else .90),front+.13,rear-.13,w*.24,.18)],OLIVE if not heavy else KHAKI)
    length=1.20 if light else 2.04 if not heavy else 2.38
    z=bottom+(top-bottom)*.45;rad=.054 if light else .082 if not heavy else .106
    s.box((0,front+.022,z),(.32 if light else .52 if not heavy else .69,.26,(top-bottom)*.62),GREEN)
    s.tube((0,front-.05,z),(0,front-length,z),rad,METAL,12 if lod<2 else 6,rad*.81)
    if lod<2:
        s.tube((0,front-.07,z),(0,front-length*.41,z),rad*1.35,OLIVE,12)
        s.tube((0,front-length+.14,z),(0,front-length-.015,z),rad*(1.15 if not heavy else 1.55),SEAM,12)
    for sign in [-1,1]:
        # Side stripe follows the slope instead of floating above the side.
        def flank(y,t):
            scale=.73 if light else .84 if not heavy else .90
            return (sign*(w*(1+(scale-1)*t)+.004),y,bottom+.095+(top-bottom-.095)*t)
        for k in range(1 if light else 2 if not heavy else 3):
            y=(front+rear)/2-.18+k*.14
            s.patch([flank(y,.22),flank(y+.068,.22),flank(y+.18,.78),flank(y+.11,.78)],BADGE)
    if lod<2:
        cx=-w*.27;yy=ty+.105
        s.tube((cx,yy,top),(cx,yy,top+(.052 if light else .135)),w*.36,GREEN,16)
        zz=top+(.055 if light else .138)
        s.tube((cx,yy,zz),(cx,yy,zz+.031),w*.38,OLIVE,16)
        if not lod:
            s.box((cx,yy,zz+.044),(.029,w*.56,.021),METAL)
            if not light:
                s.tube((w*.39,ty+.08,top),(w*.39,ty+.08,top+.035),w*.26,SEAM,14)
            if heavy:
                s.box((0,rear-.025,top-.24),(w*1.58,.36,.25),SEAM)
                for k in [-1,0,1]:s.box((k*w*.52,rear+.164,top-.24),(.044,.018,.22),LINEN)
            if light:
                s.tube((w*.59,ty+.22,top-.02),(w*.66,ty+.36,top+.54),.012,METAL,5,.005)
    return s

def artillery(lod):
    s=Model(lod);s.joint('Carriage',(0,0,.60));r=.64;s.radius=r
    s.tube((-1.03,0,r),(1.03,0,r),.109,DARK,12 if not lod else 8)
    s.plate([(.55,.41,-.36,.55,.09,.13),(.86,.43,-.35,.49,.08,.08),(1.0,.29,-.29,.34,.06,.10)],GREEN)
    for sign in [-1,1]:
        x=.90*sign;s.joint('Wheel.'+str(sign),(x,0,r))
        n=(32,16,10)[lod];section=[(-.145,.453),(-.132,.56),(-.082,r),(.082,r),(.132,.566),(.14,.46)] if lod<2 else [(-.12,.57),(0,r),(.12,.57)]
        # Open wheel centers with an annular rubber tire.
        rr=[[(x+dx,radius*cos(tau*j/n),r+radius*sin(tau*j/n)) for j in range(n)] for dx,radius in section]
        faces=[(k*n+i,k*n+(i+1)%n,((k+1)%len(rr))*n+(i+1)%n,((k+1)%len(rr))*n+i) for k in range(len(rr)) for i in range(n)]
        s.part(sum(rr,[]),faces,[RUBBER]*len(faces))
        if lod<2:
            for j in range(8):
                a=tau*j/8
                s.tube((x+.05*sign,.10*cos(a),r+.10*sin(a)),(x+.035*sign,.49*cos(a),r+.49*sin(a)),.044,OLIVE,6 if not lod else 4,.068)
        else:s.tube((x-.04,0,r),(x+.04,0,r),.49,SEAM,10)
        s.tube((x-.15,0,r),(x+.16,0,r),.149,OLIVE,14 if not lod else 8)
        s.tube((x+.16*sign,0,r),(x+.196*sign,0,r),.091,METAL,10 if not lod else 6)
        if lod<2:
            # One painted spoke tip makes wheel direction readable at review speed.
            xx=x+sign*.106
            stripe=[(xx,-.042,r+.37),(xx,.042,r+.37),(xx,.042,r+.43),(xx,-.042,r+.43)]
            s.patch(stripe if sign>0 else stripe[::-1],LINEN)
        a=(sign*.245,.28,.74);end=(sign*1.08,2.13,.14)
        s.joint('Trail.'+str(sign),a,'Carriage');s.bar(a,end,.175,.21,OLIVE)
        s.box(end,(.32,.34,.16),SEAM)
        if lod<2:
            s.bar((sign*.29,.49,.84),(sign*.98,1.97,.29),.088,.065,KHAKI)
            s.box((sign*.76,1.55,.39),(.22,.084,.18),METAL)
    s.group='Carriage'
    # Two shield wings leave a distinct open notch above the central silhouette.
    for sign in [-1,1]:
        outline=[(.10,.82),(.78,.79),(.96,1.03),(.88,1.60),(.73,1.76),(.34,1.76),(.29,1.61),(.10,1.60)]
        s.loft([[(sign*x,-.29+(z-.8)*.16+dy,z) for x,z in outline] for dy in [-.05,.05]],OLIVE)
        if lod<2:
            for x in [.39,.67]:
                for z in [1.01,1.63]:
                    y=-.29+(z-.8)*.16-.05;s.tube((sign*x,y,z),(sign*x,y-.022,z),.028,SEAM,6)
            s.bar((sign*.64,-.18,.97),(sign*.40,.37,.76),.056,.061,METAL)
    a=(0,.35,1.23);b=(0,-2.36,1.67)
    s.tube(a,b,.137,OLIVE,18 if not lod else 8,.092)
    s.tube((0,.48,1.20),(0,-.81,1.41),.192,GREEN,14 if not lod else 8,.155)
    s.tube((0,-2.19,1.642),(0,-2.4,1.68),.113,SEAM,16 if not lod else 8)
    s.box((0,.60,1.20),(.33,.56,.27),SEAM)
    if lod<2:
        for x in [-.18,.18]:s.bar((x,.45,1.02),(x,-.90,1.26),.072,.08,KHAKI)
        s.box((-.52,.46,1.05),(.26,.26,.13),KHAKI)
    return s
