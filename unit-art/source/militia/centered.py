import bpy, math, sys, os
from mathutils import Vector
from math import sin, cos, pi
from pathlib import Path
out=(Path(__file__).resolve().parents[2] / 'assets' / 'militia')
work=(Path(__file__).resolve().parents[1] / 'militia')
rev=int(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
def rgb(h):
    s=[int(h[i:i+2],16)/255 for i in [0,2,4]]
    return tuple(((v+.055)/1.055)**2.4 if v>.04045 else v/12.92 for v in s)
palette={'jacket':'475d64','edge':'627478','shade':'35494e','trouser':'615e4c','fold':'545242','boot':'403830','sole':'2d302c','gaiter':'777660','hide':'684630','seam':'876449','brass':'a58b59','bag':'9b8c64','flap':'b1a276','wool':'695d4e','peak':'4f453b','skin':'bc8868','skinlight':'c99876','ear':'a86f57','lip':'935e4c','hair':'4c3b32','eye':'57493c','scarf':'9a543b','scarf2':'b56848','metal':'485054','wood':'815836'}
mats={}
for k,h in palette.items():
    m=bpy.data.materials.new(k);m.diffuse_color=(*rgb(h),1);m.use_nodes=True
    nd=m.node_tree.nodes.get('Principled BSDF');nd.inputs['Base Color'].default_value=m.diffuse_color;nd.inputs['Roughness'].default_value=.84
    mats[k]=m
parts=[]; bone='Chest'
def put(name,vs,fs,k,smooth=False):
    me=bpy.data.meshes.new(name);me.from_pydata(vs,[],fs);me.materials.append(mats[k]);me.update()
    ob=bpy.data.objects.new(name,me);S.collection.objects.link(ob)
    for p in me.polygons:p.use_smooth=smooth
    g=ob.vertex_groups.new(name=bone);g.add(list(range(len(vs))),1,'REPLACE')
    parts.append(ob);return ob
# Horizontal elliptical sections. Superellipse exponent controls flatness of fabric panels.
def loft(name,rs,k,n=12,p=.88,smooth=False):
    vs=[]
    for cx,cy,z,rx,ry in rs:
        for i in range(n):
            a=2*pi*i/n; x=sin(a);y=-cos(a)
            vs.append((cx+rx*math.copysign(abs(x)**p,x),cy+ry*math.copysign(abs(y)**p,y),z))
    fs=[tuple(reversed(range(n)))]
    for j in range(len(rs)-1):
        for i in range(n):
            t=j*n+i;u=j*n+(i+1)%n;fs.append((t,u,u+n,t+n))
    fs.append(tuple(range(len(vs)-n,len(vs))))
    return put(name,vs,fs,k,smooth)
def tube(name,rows,k,n=10,smooth=False):
    vs=[];centers=[Vector(r[0]) for r in rows]
    for j,(center,r,s) in enumerate(rows):
        axis=(centers[min(j+1,len(rows)-1)]-centers[max(0,j-1)]).normalized()
        ref=Vector((0,-1,0)) if abs(axis.y)<.8 else Vector((1,0,0))
        v=(ref-axis*ref.dot(axis)).normalized();u=v.cross(axis).normalized()
        for i in range(n):
            a=2*pi*i/n;vs.append(centers[j]+u*r*cos(a)+v*s*sin(a))
    fs=[tuple(reversed(range(n)))]
    for j in range(len(rows)-1):
        for i in range(n):
            a=j*n+i;b=j*n+(i+1)%n;fs.append((a,b,b+n,a+n))
    fs.append(tuple(range(len(vs)-n,len(vs))))
    return put(name,vs,fs,k,smooth)
def oval(name,c,r,k,n=10,l=5,smooth=False):
    rs=[]
    for j in range(l+1):
        a=-1.52+3.04*j/l
        rs.append((c[0],c[1],c[2]+r[2]*sin(a),max(.0003,r[0]*cos(a)),max(.0003,r[1]*cos(a))))
    return loft(name,rs,k,n,1,smooth)
def patch(name,pts,k):
    return put(name,pts,[tuple(range(len(pts)))],k)
def tape(name,path,w,k):
    vs=[]
    for i,pt in enumerate(path):
        d=Vector(path[min(len(path)-1,i+1)])-Vector(path[max(0,i-1)])
        q=Vector((d.z,0,-d.x)).normalized()*w/2
        vs.extend([Vector(pt)-q,Vector(pt)+q])
    return put(name,vs,[(i,i+1,i+3,i+2) for i in range(0,len(vs)-2,2)],k)
bones={'Root':((0,0,0),(0,0,.2),None),'Pelvis':((0,0,.82),(0,0,1.04),'Root'),'Chest':((0,0,1.04),(0,-.045,1.46),'Pelvis'),'Head':((0,-.045,1.46),(0,-.08,1.82),'Chest')}
for side,x,y in [('R',-.135,.054),('L',.151,-.073)]:
    dx=-.025 if side=='R' else .03
    hip=(x*.72,0,.89); knee=(x,y-.025,.53); ankle=(x+dx,y,.18)
    bones[side+'Thigh']=(hip,knee,'Pelvis');bones[side+'Shin']=(knee,ankle,side+'Thigh');bones[side+'Foot']=(ankle,(x+dx,y-.145,.073),side+'Shin')
    bone=side+'Foot'
    for k,levels in [('sole',[(.014,.078,.147,-.046),(.034,.083,.15,-.047),(.049,.082,.149,-.048)]),('boot',[(.045,.079,.146,-.048),(.088,.08,.14,-.048),(.118,.074,.12,-.036),(.157,.059,.067,.002),(.235,.056,.06,.008)])]:
        loft(side+' boot '+k,[(x+dx,y+cy,z,rx,ry) for z,rx,ry,cy in levels],k,12,.72)
    bone=side+'Shin'
    loft(side+' wrapped gaiter',[(x+dx,y,.158,.061,.066),(x+dx,y,.18,.066,.071),(x+dx,y,.32,.067,.074),(x+dx*.6,y,.38,.081,.081)],'gaiter',10)
    for i in range(3):
        z=.202+i*.049
        loft(side+' puttee edge',[(x+dx,y,z,.067,.072),(x+dx,y,z+.011,.069,.073)],'fold',10)
    leg=loft(side+' pleated field trousers',[(x+dx*.6,y,.34,.068,.07),(x+dx*.6,y,.373,.087,.085),(x+dx*.6,y+.008,.397,.079,.085),(x,y+.004,.449,.099,.098),(x,y-.022,.512,.093,.104),(x,y-.015,.544,.104,.115),(x*.95,y*.60,.646,.098,.101),(x*.78,y*.27,.79,.112,.12),(x*.70,.006,.914,.109,.13)],'trouser',12)
    g=leg.vertex_groups.new(name=side+'Thigh');base=leg.vertex_groups[bone]
    for v in leg.data.vertices:
        w=min(1,max(0,(v.co.z-.46)/.14));g.add([v.index],w,'REPLACE');base.add([v.index],1-w,'REPLACE')
bone='Pelvis'
loft('Jacket • divided lower skirt',[(0,0,.814,.203,.146),(0,.003,.826,.208,.15),(0,.009,.925,.19,.139),(0,.01,1.027,.158,.119)],'jacket',16,.74)
bone='Chest'
loft('Work coat • shaped yoke and chest',[(0,.009,.965,.16,.126),(0,.004,1.046,.164,.125),(0,-.002,1.115,.186,.139),(0,-.013,1.257,.209,.151),(0,-.02,1.38,.228,.151),(0,-.023,1.435,.222,.132),(0,-.034,1.481,.161,.11),(0,-.042,1.49,.085,.084)],'jacket',16,.77)
loft('Leather waist belt',[(0,.006,.989,.17,.134),(0,.005,1.035,.172,.136)],'hide',16,.75)
patch('Belt buckle',[(-.031,-.135,.992),(.026,-.135,.992),(.026,-.135,1.030),(-.031,-.135,1.030)],'brass')
tape('Coat overlap',[(.016,-.148,.825),(.018,-.133,.982),(.014,-.148,1.12),(.018,-.176,1.3),(.013,-.179,1.38)],.015,'edge')
for x in [-.123,.133]:
    y=-.157
    patch('Pocket bellows',[(x-.044,y,1.32),(x+.043,y,1.32),(x+.041,y-.008,1.225),(x,y-.013,1.216),(x-.045,y-.007,1.23)],'shade')
    patch('Pointed pocket flap',[(x-.05,y-.013,1.335),(x+.049,y-.013,1.335),(x+.044,y-.02,1.303),(x,y-.024,1.285),(x-.047,y-.02,1.301)],'edge')
for z in [1.075,1.157,1.237,1.32]:
    oval('Horn button',(.012,-.149-(z-1.07)*.12,z),(.009,.005,.009),'brass',7,2)
# Collar and neckerchief sit in the open V of the work coat.
loft('Neck',[(0,-.055,1.43,.068,.069),(0,-.06,1.59,.065,.067)],'skin',12)
loft('Knotted neckerchief',[(0,-.043,1.443,.105,.094),(0,-.054,1.466,.109,.102),(0,-.063,1.499,.088,.09),(0,-.063,1.523,.083,.083)],'scarf',14)
patch('Scarf tail',[(-.044,-.15,1.485),(.044,-.153,1.471),(.032,-.18,1.414),(-.002,-.185,1.373),(-.02,-.177,1.427)],'scarf2')
for s in [-1,1]:
    patch('Folded collar',[(s*.066,-.129,1.502),(s*.155,-.121,1.458),(s*.113,-.17,1.394),(s*.043,-.165,1.453)],'edge')
# A hand-cut head with cheek, brow, jaw and nose planes, looking slightly left.
bone='Head'
head_start=len(parts)
loft('Face • jaw and temples',[(0,-.083,1.526,.038,.045),(0,-.089,1.544,.073,.065),(0,-.086,1.572,.092,.084),(0,-.073,1.617,.106,.102),(0,-.068,1.658,.113,.11),(0,-.065,1.712,.115,.114),(0,-.065,1.774,.111,.111),(0,-.058,1.82,.095,.102),(0,-.055,1.84,.05,.058)],'skin',16,.78)
for s in [-1,1]:
    oval('Outer ear',(s*.11,-.045,1.654),(.024,.024,.038),'skin',8,4)
    oval('Ear shadow',(s*.127,-.05,1.655),(.008,.015,.022),'ear',8,3)
    patch('Temple sideburn',[(s*.101,-.115,1.725),(s*.116,-.081,1.727),(s*.116,-.081,1.673),(s*.104,-.109,1.66)],'hair')
    patch('Eyebrow',[(s*.019,-.181,1.703),(s*.049,-.178,1.715),(s*.083,-.158,1.703),(s*.049,-.18,1.701),(s*.019,-.182,1.694)],'hair')
    patch('Eye crease',[(s*.022,-.181,1.680),(s*.048,-.18,1.688),(s*.071,-.167,1.683),(s*.049,-.18,1.677)],'eye')
    patch('Lower eyelid',[(s*.027,-.179,1.676),(s*.051,-.177,1.674),(s*.067,-.17,1.679),(s*.053,-.177,1.668)],'skinlight')
put('Bridge and nose tip',[(0,-.181,1.707),(-.019,-.177,1.664),(.019,-.177,1.664),(-.023,-.18,1.633),(.023,-.18,1.633),(0,-.208,1.641),(0,-.184,1.63)],[(0,1,5),(0,5,2),(1,3,5),(5,4,2),(3,6,5),(5,6,4)],'skinlight')
for s in [-1,1]:
    patch('Trim moustache',[(0,-.18,1.623),(s*.026,-.178,1.626),(s*.047,-.169,1.613),(s*.051,-.165,1.603),(s*.022,-.175,1.610),(0,-.181,1.612)],'hair')
patch('Mouth',[(-.031,-.173,1.597),(0,-.178,1.599),(.034,-.172,1.597),(.006,-.178,1.592)],'lip')
# Slouched wool cap with a separate visor and panel seams.
loft('Cap band',[(0,-.063,1.725,.117,.121),(0,-.063,1.755,.12,.124)],'peak',16)
cap=loft('Slouch cap',[(0,-.065,1.746,.119,.125),(-.007,-.072,1.768,.137,.144),(-.016,-.075,1.801,.141,.143),(-.022,-.066,1.837,.115,.115),(-.026,-.058,1.86,.066,.071),(-.024,-.057,1.866,.018,.021)],'wool',16)
loft('Stitched visor',[(0,-.159,1.726,.105,.061),(0,-.161,1.734,.11,.067),(0,-.156,1.742,.103,.063)],'peak',14,.78)
oval('Crown button',(-.024,-.057,1.868),(.017,.017,.007),'peak',8,3)
from mathutils import Matrix
for ob in parts[head_start:]:
    for v in ob.data.vertices:v.co=Vector((0,-.06,0))+Matrix.Rotation(.09,3,'Z')@(v.co-Vector((0,-.06,0)))
# Broad canvas satchel and leather shoulder strap.
bone='Chest'
bagx=.241 if rev>=2 else .207
loft('Haversack • gusset',[(bagx,.064,.851,.079,.104),(bagx,.064,.876,.095,.119),(bagx+.006,.069,1.035,.089,.122),(bagx-.006,.07,1.106,.084,.108)],'bag',12,.55)
loft('Overhanging canvas flap',[(bagx+.007,.068,1.02,.094,.124),(bagx+.005,.066,1.075,.096,.124),(bagx-.007,.069,1.108,.085,.11)],'flap',12,.58)
for yy in [-.003,.121]:
    x=bagx+.1
    put('Bag closure',[(x,yy-.012,.956),(x,yy+.012,.956),(x+.002,yy+.012,1.054),(x+.002,yy-.012,1.054)],[(0,1,2,3)],'hide')
tape('Cross-body webbing',[(-.17,.063,1.46),(-.165,-.026,1.483),(-.16,-.121,1.452),(-.111,-.164,1.399),(-.031,-.179,1.313),(.067,-.168,1.207),(.141,-.145,1.134),(.193,-.094,1.083),(bagx,-.045,1.047)],.038,'hide')
tape('Back of shoulder sling',[(-.168,.064,1.46),(-.136,.112,1.407),(-.043,.142,1.309),(.066,.145,1.195),(.16,.122,1.09),(bagx,.147,1.046)],.041,'hide')
tape('Strap keeper',[(-.116,-.17,1.407),(-.104,-.174,1.392)],.045,'brass')
# Sleeves shaped along bent arms with work-shirt cuffs and separate thumb masses.
for side,sh,el,wr,hand in [('R',(-.197,-.012,1.405),(-.309,-.035,1.118),(-.171,-.204,1.15),(-.124,-.237,1.166)),('L',(.197,-.01,1.404),(.321,-.074,1.139),(.255,-.26,1.262),(.213,-.292,1.300))]:
    sh,el,wr,hand=map(Vector,(sh,el,wr,hand))
    bones[side+'Arm']=(sh,el,'Chest');bones[side+'Forearm']=(el,wr,side+'Arm');bones[side+'Hand']=(wr,hand,side+'Forearm')
    bone=side+'Arm';tube('Coat upper sleeve',[(sh,.086,.093),(sh.lerp(el,.22),.106,.097),(sh.lerp(el,.62),.081,.084),(sh.lerp(el,.85),.084,.078),(el,.077,.075)],'jacket',12)
    bone=side+'Forearm';tube('Coat lower sleeve',[(el,.078,.075),(el.lerp(wr,.24),.08,.079),(el.lerp(wr,.43),.069,.072),(el.lerp(wr,.69),.073,.068),(wr,.054,.054)],'jacket',12)
    tube('Turned cuff',[(el.lerp(wr,.79),.066,.068),(el.lerp(wr,.83),.071,.068),(wr,.059,.058)],'edge',12)
    bone=side+'Hand';tube('Hand palm',[(wr,.044,.042),(wr.lerp(hand,.5),.05,.049),(hand,.052,.044)],'skin',10)
    oval('Gripping fingers',hand,(.055,.046,.048),'skin',10,4)
    oval('Thumb ridge',hand+Vector((-.018,-.025,.027)),(.036,.024,.023),'skinlight',9,3)
# Nonfunctional solid carried prop, modeled for silhouette.
bone='Weapon'
bones['Weapon']=((-.12,-.239,1.175),(.27,-.31,1.325),'RHand')
def gunpt(x,dy=0,dz=0):return (x,-.26-.16*x+dy,1.22+.39*x+dz)
def profile(name,outline,th,k):
    vs=[gunpt(x,dy,z) for dy in [-th,th] for x,z in outline];n=len(outline)
    fs=[tuple(range(n)),tuple(reversed(range(n,2*n)))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    return put(name,vs,fs,k)
profile('Wooden stock silhouette',[(-.443,-.074),(-.447,.014),(-.208,.025),(-.119,.022),(.31,.021),(.342,.003),(.323,-.019),(-.06,-.022),(-.139,-.047),(-.201,-.033)],.023,'wood')
tube('Solid barrel silhouette',[(gunpt(.004,0,.034),.018,.017),(gunpt(.30,0,.034),.017,.016),(gunpt(.562,0,.034),.013,.013)],'metal',8)
for x in [.12,.294]:profile('Stock band',[(x,-.021),(x+.016,-.021),(x+.016,.052),(x,.052)],.025,'metal')
bones['Muzzle']=(gunpt(.562,0,.034),gunpt(.59,0,.034),'Weapon')
# Revision hooks from review.
exec((work/'revision.py').read_text() if rev>=2 else '')
exec((work/'center.py').read_text())
# Retain a poseable source and a one-primitive, palette-textured exchange model.
arm=bpy.data.armatures.new('Militia skeleton');rig=bpy.data.objects.new('Militia • rig',arm);S.collection.objects.link(rig)
bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
for name,(a,b,parent) in bones.items():
    eb=arm.edit_bones.new(name);eb.head=a;eb.tail=b
    if parent:eb.parent=arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT');bpy.ops.object.select_all(action='DESELECT')
for o in parts:o.select_set(True)
bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();fig=bpy.context.object;fig.name='Militia • LOD0'
# Make normals consistent within each closed component; keep two-sided surface patches.
import bmesh
bm=bmesh.new();bm.from_mesh(fig.data);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(fig.data);bm.free()
keys=list(palette);uv=fig.data.uv_layers.new(name='Palette')
for poly in fig.data.polygons:
    idx=keys.index(fig.material_slots[poly.material_index].material.name)
    flat=max(range(3),key=lambda j: abs(poly.normal[j]))
    axes=[j for j in range(3) if j!=flat]
    # Per-face planar mapping with a margin inside the material swatch.
    for li in poly.loop_indices:
        pos=fig.data.vertices[fig.data.loops[li].vertex_index].co
        a,b=[.08+.84*min(1,max(0,.5+(pos[j]-poly.center[j])*2)) for j in axes]
        uv.data[li].uv=((idx%8+a)/8,(idx//8+b)/4)
im=bpy.data.images.load(str(work/'weave.png'));im.pack()
mat=bpy.data.materials.new('Militia • shared swatches');mat.use_nodes=True;nt=mat.node_tree;tex=nt.nodes.new('ShaderNodeTexImage');tex.image=im;tex.interpolation='Linear';nt.links.new(tex.outputs['Color'],nt.nodes.get('Principled BSDF').inputs['Base Color']);nt.nodes.get('Principled BSDF').inputs['Roughness'].default_value=.84
fig.data.materials.clear();fig.data.materials.append(mat)
fig.parent=rig;mod=fig.modifiers.new('Pose skeleton','ARMATURE');mod.object=rig;rig.hide_set(True)
fig.data.calc_loop_triangles();print('FINAL_TRIANGLES',len(fig.data.loop_triangles),flush=True)
if rev>=2:
    rig.hide_set(False);bpy.ops.object.select_all(action='DESELECT');fig.select_set(True);rig.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out/'militia.glb'),use_selection=True,export_animations=False,export_yup=True)
    rig.hide_set(True)
def aim(o,p):o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
studio=bpy.data.collections.new('Review studio');S.collection.children.link(studio)
def move(o):
    for c in list(o.users_collection):c.objects.unlink(o)
    studio.objects.link(o)
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,.012));ground=bpy.context.object;move(ground)
gm=bpy.data.materials.new('Backdrop');gm.diffuse_color=(*rgb('aaa99b'),1);ground.data.materials.append(gm)
def light(name,loc,energy,size,color):
    d=bpy.data.lights.new(name,'AREA');d.energy=energy;d.shape='DISK';d.size=size;d.color=color
    o=bpy.data.objects.new(name,d);studio.objects.link(o);o.location=loc;aim(o,(0,0,1))
light('Window',(-3,-4,5),360,4,(1,.89,.76));light('Sky fill',(3,-2,3.8),245,4,(.85,.94,1));light('Rim',(1.8,2.4,4.1),410,3,(1,.93,.8))
S.world=bpy.data.worlds.new('Daylight');S.world.color=(.32,)*3
cam=bpy.data.objects.new('Portrait',bpy.data.cameras.new('Portrait'));studio.objects.link(cam);S.camera=cam;cam.data.type='ORTHO'
S.render.engine='CYCLES';S.cycles.samples=10 if rev==1 else 42;S.cycles.use_denoising=False
S.view_settings.view_transform='AgX';S.render.image_settings.file_format='PNG'
def view(pos,target,scale,w,h):
    cam.location=pos;aim(cam,target);cam.data.ortho_scale=scale;S.render.resolution_x=w;S.render.resolution_y=h;S.render.resolution_percentage=100
def render(file):
    S.render.filepath=str(file);bpy.ops.render.render(write_still=True)
view((2,-5.7,2.11),(.035,-.01,.944),2.16,620 if rev==1 else 800,720 if rev==1 else 944)
if rev>=2:
    bpy.ops.object.select_all(action='DESELECT');fig.select_set(True);bpy.context.view_layer.objects.active=fig
    for area in bpy.context.screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active;space.region_3d.view_perspective='CAMERA';space.shading.color_type='TEXTURE';space.overlay.show_overlays=False
    bpy.context.preferences.filepaths.save_version=0;S.render.filepath='//militia.png';bpy.ops.wm.save_as_mainfile(filepath=str(out/'militia.blend'),compress=True)
render(out/'militia.png' if rev>=2 else work/'draft.png')
if rev>=2:
    view((3.7,4.3,2.6),(0,0,.95),2.18,500,630);render(out/'rear.png')
    view((2,-4,5.4),(0,0,.96),2.18,360,360);render(work/'map-new.png')
