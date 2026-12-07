# Finalize crown curvature and roll the edge outward around the sides.
for ob in parts:
    for v in ob.data.vertices:
        x,y,z=v.co
        if 'Helmet • pressed crown' in ob.name:
            f=min(1,max(0,(z-1.752)/.145))
            v.co.z-=.020*f
            v.co.x*=1+.045*(1-f)
            v.co.y=(y+.063)*(1+.040*(1-f))-.063
        if 'Helmet • rolled skirt' in ob.name:
            f=max(0,min(1,(1.762-z)/.023))
            v.co.x*=1+.043*f
            v.co.y=(y+.063)*(1+.04*f)-.063
        if 'Webbing brace' in ob.name and y<-.10:v.co.y-=.008
        if ob.name.startswith('Mouth'):v.co.y-=.010
        if ob.name.startswith('Face •') and z<1.6:v.co.x*=1.05
    if 'Helmet • pressed crown' in ob.name:
        for poly in ob.data.polygons:poly.use_smooth=len(poly.vertices)==4
bone='Chest'
# The blanket's end grain shows the rolled cloth without a high-poly helix.
for sign in [-1,1]:
    vs=[];fs=[]
    for j in range(25):
        a=j/24*2*pi*1.65;r=.009+.0019*j
        for offset in [0,.0055]:
            vs.append((sign*.2386,.181+(r+offset)*cos(a),1.505+(r+offset)*sin(a)))
        if j:fs.append((2*j-2,2*j-1,2*j+1,2*j))
    put('Rolled blanket • folded edge',vs,fs,'rollshade')
    # Buttoned epaulettes emphasize the crisp shoulder line.
    patch('Shoulder tab',[(sign*.107,-.058,1.486),(sign*.130,-.090,1.477),(sign*.208,-.061,1.451),(sign*.218,-.014,1.452),(sign*.132,-.029,1.487)],'edge')
    oval('Shoulder tab button',(sign*.13,-.056,1.485),(.009,.009,.005),'brass',7,2)
    x=sign*.125
    patch('Pack strap clasp',[(x-.016,.292,1.25),(x+.016,.292,1.25),(x+.016,.292,1.269),(x-.016,.292,1.269)],'brass')
# Wide flap point across back face, stitched edge in the same fabric family.
patch('Pack • envelope flap',[(-.167,.284,1.409),(.167,.284,1.409),(.153,.287,1.346),(0,.292,1.305),(-.153,.287,1.346)],'flap')
tape('Pack • flap hem',[(-.153,.288,1.346),(0,.293,1.305),(.153,.288,1.346)],.008,'bag')
# Marching boots with a defined top and gusset; minimal knee folds above.
for side,x,y in [('R',-.115,.158),('L',.121,-.152)]:
    dx=-.025 if side=='R' else .03
    bone=side+'Shin'
    loft('Boot • upper welt',[(x+dx*.7,y,.338,.076,.079),(x+dx*.7,y,.351,.079,.081)],'hide',10)
    patch('Knee fold',[(x-.071,y-.093,.54),(x-.013,y-.128,.50),(x+.069,y-.102,.53),(x-.009,y-.128,.487)],'fold')
    bone=side+'Foot'
    for i in range(3):
        q=y-.081-i*.014;z=.148-i*.009
        tape('Boot lace',[(x+dx-.034,q,z),(x+dx,q-.012,z+.003),(x+dx+.034,q,z)],.005,'seam')
# Join each bent sleeve across a common elbow ring. This also removes the two internal caps.
import bmesh
for side in ('R','L'):
    upper=next(o for o in parts if o.name.startswith('Coat upper sleeve') and o.vertex_groups[0].name==side+'Arm')
    lower=next(o for o in parts if o.name.startswith('Coat lower sleeve') and o.vertex_groups[0].name==side+'Forearm')
    n=12
    a=list(upper.data.vertices)[-n:];b=list(lower.data.vertices)[:n]
    shift=min(range(n),key=lambda d:sum((a[i].co-b[(i+d)%n].co).length_squared for i in range(n)))
    for i in range(n):
        joint=a[i].co.lerp(b[(i+shift)%n].co,.5)
        a[i].co=joint;b[(i+shift)%n].co=joint
    for o,ring in [(upper,a),(lower,b)]:
        bm=bmesh.new();bm.from_mesh(o.data);target={v.index for v in ring}
        caps=[f for f in bm.faces if {v.index for v in f.verts}==target]
        bmesh.ops.delete(bm,geom=caps,context='FACES_ONLY');bm.to_mesh(o.data);bm.free()
# Add restrained warm sclera and iris to open the narrowed eye shape.
bone='Head'
origin=Vector((0,-.06,0));headmat=Matrix.Rotation(-.11,3,'Z')
def facept(p):return origin+headmat@(Vector(p)-origin)
for sign in [-1,1]:
    def eye_surface(x,z):
        return facept((sign*x,-.183+.20*(x-.027),z))
    patch('Visible eye', [eye_surface(.025,1.682),eye_surface(.049,1.686),eye_surface(.067,1.683),eye_surface(.049,1.678)],'flap')
    patch('Iris', [eye_surface(.041,1.686)+Vector((0,-.001,0)),eye_surface(.052,1.685)+Vector((0,-.001,0)),eye_surface(.052,1.679)+Vector((0,-.001,0)),eye_surface(.044,1.679)+Vector((0,-.001,0))],'hair')
patch('Lower lip plane',[facept((x,y,z)) for x,y,z in [(-.030,-.177,1.595),(.001,-.183,1.595),(.029,-.176,1.596),(.007,-.180,1.587),(-.012,-.181,1.588)]],'ear')
