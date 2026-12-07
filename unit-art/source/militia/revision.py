# Broaden the bottom of the coat just enough to clear the stepping thigh.
for o in parts:
    for v in o.data.vertices:
        x,y,z=v.co
        if 'lower skirt' in o.name:
            f=min(1,max(0,(1.0-z)/.155))
            v.co.x*=1+.13*f
            v.co.y=(v.co.y-.01)*(1+.17*f)+.01
            v.co.z-=.017*f
        if 'pleated field trousers' in o.name and z>.77:
            f=min(1,(z-.77)/.09)
            v.co.y=y*(1-.18*f)
            v.co.x=x*(1-.08*f)
        if 'Stitched visor' in o.name:
            w=max(0,min(1,(-y-.102)/.12))
            v.co.y-=.036*w
            v.co.z-=.019*w*w
        if 'Slouch cap' in o.name or 'Crown button' in o.name:
            f=max(0,min(1,(z-1.752)/.10))
            v.co.x-=.019*f
            v.co.y-=.013*f
            v.co.z-=.018*f
    if any(n in o.name for n in ('Face •','Gripping fingers','Hand palm','Thumb ridge','Outer ear','upper sleeve','lower sleeve','Crown button')):
        for p in o.data.polygons:p.use_smooth=True
# More rounded shoulder entry, retaining broad cloth folds on the elbows.
for o in parts:
    if 'upper sleeve' in o.name:
        vs=o.data.vertices
        center=sum((v.co for v in vs[:12]),Vector())/12
        for v in vs[:12]:v.co=center+(v.co-center)*.58+Vector((0,0,.026))
# A shaped scarf knot sits proud of the two collars.
bone='Chest'
oval('Scarf knot',(-.009,-.15,1.467),(.044,.033,.031),'scarf',9,3)
patch('Fold on scarf end',[(-.012,-.184,1.449),(.015,-.189,1.448),(.038,-.183,1.374),(.026,-.185,1.36),(.006,-.19,1.397)],'scarf2')
# Piping sewn into the cap, converging at the off-center crown.
bone='Head'
for x in [-1,1]:
    tape('Cap panel welt',[(x*.108-.012,-.152,1.764),(x*.088-.023,-.163,1.798),(x*.053-.035,-.139,1.824),(-.044,-.075,1.848)],.0045,'peak')
# Knees, boot tongues and the turned coat hem.
for side,x,y in [('R',-.135,.054),('L',.151,-.073)]:
    bone=side+'Shin'
    patch('Pressed knee fold',[(x-.082,y-.071,.519),(x-.013,y-.131,.508),(x+.07,y-.091,.528),(x+.015,y-.128,.499)],'fold')
    bone=side+'Foot';xx=x+(-.025 if side=='R' else .03)
    for i in range(3):
        q=y-.081-i*.014;z=.148-i*.009
        tape('Boot lace',[(xx-.034,q,z),(xx,q-.012,z+.003),(xx+.034,q,z)],.005,'seam')
bone='Pelvis'
for x in [-1,1]:
    tape('Hem pocket lip',[(x*.094,-.156,.935),(x*.138,-.144,.92),(x*.176,-.123,.915)],.012,'shade')
# Simple thumb and finger separations are visible at portrait scale.
for side,pt in [('R',(-.124,-.237,1.166)),('L',(.213,-.292,1.300))]:
    bone=side+'Hand';x,y,z=pt
    for i in [-1,0,1]:
        patch('Folded finger crease',[(x-.02+i*.014,y-.044,z+.011),(x-.016+i*.014,y-.048,z+.004),(x-.01+i*.014,y-.041,z-.009)],'ear')
# Keep the entire scalp inside the slouched crown and retain a clear view of the eyes.
for ob in parts:
    for vert in ob.data.vertices:
        x,y,z=vert.co
        if ob.name.startswith('Face •') and z>1.72:
            f=min(1,(z-1.72)/.067)
            vert.co.x=x*(1-.28*f)-.015*f
            vert.co.y=(y+.062)*(1-.28*f)-.062
            vert.co.z=z-.047*f
        if ob.name.startswith('Stitched visor'):
            f=max(0,min(1,(-y-.11)/.145))
            vert.co.z+=.013*f
            vert.co.y+=.008*f
# Follow the legacy of a wool civilian cap with a clipped, irregular nape beneath it.
bone='Head'
verts=[];faces=[];n=15
for row in range(4):
    for i in range(n):
        a=math.radians(67+226*i/(n-1))
        back=max(0,-cos(a));lower=1.665-.052*back+.004*sin(i*3.1)
        z=[lower,lower+.024,1.700,1.745][row]
        rx=[.113,.116,.118,.115][row];ry=[.104,.108,.115,.118][row]
        px=rx*math.copysign(abs(sin(a))**.78,sin(a));py=-ry*math.copysign(abs(cos(a))**.78,cos(a))-.065
        v=Vector((0,-.06,0))+Matrix.Rotation(.09,3,'Z')@(Vector((px,py,z))-Vector((0,-.06,0)))
        verts.append(v)
        if row and i:
            j=len(verts)-1;faces.append((j-n-1,j-n,j,j-1))
put('Cropped hair beneath cap',verts,faces,'hair')
# Dark raised top plane helps the wooden prop read against the work coat.
bone='Weapon'
profile('Dark upper silhouette',[(-.143,.013),(.112,.013),(.12,.044),(-.109,.054),(-.142,.042)],.024,'metal')
