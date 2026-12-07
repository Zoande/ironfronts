"""Build the Ironfronts scout car from original mesh profiles and the shared land atlas."""
import bpy, bmesh, sys, math, json, os
from math import sin, cos, pi, tau
from mathutils import Vector, Matrix
from pathlib import Path
src=Path(__file__).resolve().parent
repo=src.parents[2]
out=repo/'unit-art/assets/armored-car'
out.mkdir(parents=True,exist_ok=True)
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
lod=int(args[0]) if args else 0
draft='draft' in args
early='utility' in args
if early:
    out=out/'utility';out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
vs=[]; fs=[]; tiles=[]; groups={}; bone='Hull'
def part(points,faces,tile):
    i=len(vs); vs.extend(tuple(p) for p in points); groups.setdefault(bone,[]).extend(range(i,len(vs)))
    for j,f in enumerate(faces):
        fs.append(tuple(i+k for k in f));tiles.append(tile[j] if isinstance(tile,list) else tile)
def rings(rows,tile,top=None):
    n=len(rows[0]);points=[p for row in rows for p in row]
    faces=[tuple(range(n-1,-1,-1))];mats=[tile]
    for j in range(len(rows)-1):
        for i in range(n):
            a=j*n+i;b=j*n+(i+1)%n;faces.append((a,b,b+n,a+n));mats.append(tile)
    faces.append(tuple(range(len(points)-n,len(points))));mats.append(tile if top is None else top)
    part(points,faces,mats)
def box(c,size,tile):
    x,y,z=c;w,l,h=[v/2 for v in size]
    rings([[(x-w,y-l,k),(x+w,y-l,k),(x+w,y+l,k),(x-w,y+l,k)] for k in (z-h,z+h)],tile)
def shape(rows,tile,top=None):
    # clipped corners make the nose and tail easy to distinguish from above
    rings([[(-w+c,a,z),(w-c,a,z),(w,a+d,z),(w,b-d,z),(w-c,b,z),(-w+c,b,z),(-w,b-d,z),(-w,a+d,z)] for z,w,a,b,c,d in rows],tile,top)
def rod(a,b,r,tile,n=10,r2=None):
    a=Vector(a);b=Vector(b);axis=(b-a).normalized()
    u=axis.cross(Vector((0,0,1)) if abs(axis.z)<.88 else Vector((0,1,0))).normalized();v=axis.cross(u)
    rings([[p+rad*(u*cos(tau*i/n)+v*sin(tau*i/n)) for i in range(n)] for p,rad in [(a,r),(b,r if r2 is None else r2)]],tile)
def panel(pts,tile):part(pts,[tuple(range(len(pts)))],tile)
def patch_x(x,outline,tile):panel([(x,y,z) for y,z in outline],tile)
def plate(c,sz,tile,edge=.035):
    x,y,z=c;w,l,h=[v/2 for v in sz];e=min(w*.4,l*.4,edge)
    rows=[]
    for zz,ww,ll in [(z-h,w-.012,l-.012),(z-h+.014,w,l),(z+h-.014,w,l),(z+h,w-.012,l-.012)]:
        rows.append([(x+a,y+b,zz) for a,b in [(-ww+e,-ll),(ww-e,-ll),(ww,-ll+e),(ww,ll-e),(ww-e,ll),(-ww+e,ll),(-ww,ll-e),(-ww,-ll+e)]])
    rings(rows,tile)
# lower chassis, armored hull belt, sloping prow, raised crew compartment
if early:
    exec(compile((src/'utility.py').read_text(),str(src/'utility.py'),'exec'))
else:
    box((0,.02,.58),(1.24,3.54,.21),8)
    shape([(.65,.55,-1.92,1.76,.11,.13),(.86,.738,-2.015,1.90,.095,.15),(1.055,.758,-1.99,1.89,.09,.13)],6)
    shape([(1.055,.757,-1.99,1.89,.09,.13),(1.198,.652,-1.86,1.76,.11,.12)],0)
    shape([(1.186,.660,-.78,1.39,.12,.19),(1.596,.550,-.485,1.19,.13,.18),(1.634,.518,-.443,1.14,.11,.16)],6,0)
    shape([(1.195,.584,-1.87,-.628,.094,.084),(1.27,.538,-1.72,-.65,.105,.075)],0)
# mechanical silhouette, independent knuckles and rolling wheels
base={'Root':((0,0,0),None),'Hull':((0,.02,.68),'Root'),'Turret':((0,.285,1.625),'Hull')}
if early:del base['Turret']
wheeldefs=[];radius=.555 if early else .485
for sign,side in [(-1,'L'),(1,'R')]:
    for j,y in enumerate([-1.40,1.31] if early else [-1.255,1.195]):
        x=sign*(.951 if early else .845);label=side+('F' if j==0 else 'R');ax='Steer.'+label;spin='Wheel.'+label
        base[ax]=((x,y,radius),'Root');base[spin]=((x,y,radius),ax);wheeldefs.append((label,ax,spin))
        bone=spin
        first=len(vs)
        n=[22,14,8][lod]
        # Cross-section of the tire and embossed steel rim, with dark rubber shoulders.
        def axle_rings(section,tile):
            rings([[(x+sign*d,y+r*cos(tau*k/n),radius+r*sin(tau*k/n)) for k in range(n)] for d,r in section],tile)
        if lod>=1:
            axle_rings([(-.145,.43),(.11,.485),(.178,.419)],7)
        else:
            axle_rings([(-.162,.352),(-.145,.423),(-.102,.479),(.092,.479),(.147,.432),(.170,.343),(.167,.276)],7)
        def cap(d,r,depth,tile,count):
            rod((x+sign*d,y,radius),(x+sign*(d+depth),y,radius),r,tile,count)
        cap(.163,.289,.023,1 if early else 6,[18,12,8][lod])
        if lod<2:
            if lod==0:cap(.186,.229,.016,12 if early else 0,16)
            cap(.202,.112,.046,4,12 if not lod else 8)
            if lod==0:cap(.246,.081,.013,6,10)
        if lod==0:
            # One offset tire bar per sector, tapered at both shoulders.
            for k in range(n):
                a=tau*k/n;rad=Vector((0,cos(a),sin(a)));t=Vector((0,-sin(a),cos(a)));center=Vector((x,y,radius))
                pts=[]
                for rr in [.465,.485]:
                    for axoff,toff in [(-.115,-.043),(-.115,.003),(.105,.068),(.118,.019)]:
                        pts.append(center+Vector((axoff,0,0))+rad*rr+t*toff)
                part(pts,[(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],8)
            for k in range(6):
                a=tau*k/6;cy=y+.163*cos(a);cz=radius+.163*sin(a)
                rod((x+sign*.199,cy,cz),(x+sign*.214,cy,cz),.027,8,6)
            # Pale valve stencil doubles as a visible rotation reference.
            patch_x(x+sign*.205,[(y+.12,radius+.025),(y+.222,radius+.025),(y+.222,radius+.051),(y+.12,radius+.051)],12)
        if early:
            for i in range(first,len(vs)):
                vx,vy,vz=vs[i];vs[i]=(vx,y+(vy-y)*radius/.485,radius+(vz-radius)*radius/.485)
        bone='Hull'
        if lod<2 and not early:
            # Two narrow individual armored mudguards, leaving daylight between the axles.
            rows=[]
            for a in [-1.12,-.78,-.42,0,.42,.78,1.12]:
                yy=y+.576*sin(a);zz=radius+.576*cos(a)
                rows.append([(sign*.684,yy,zz),(sign*1.065,yy,zz),(sign*1.065,yy,zz-.039),(sign*.684,yy,zz-.039)])
            rings(rows,6)
    if lod<2 and not early:
        box((sign*.833,-.02,.54),(.27,.96,.073),4)
        for yc in [-.34,.31]:box((sign*.752,yc,.61),(.16,.091,.15),8)
if not early:
    # Rear-mounted spare and a clear lower bumper line.
    bone='Hull'
    if lod<2:
        rod((0,1.829,1.131),(0,1.99,1.131),.337,7,18 if not lod else 10)
        rod((0,1.99,1.131),(0,2.025,1.131),.337,7,18 if not lod else 10,r2=.306)
        rod((0,2.025,1.131),(0,2.051,1.131),.186,0,14 if not lod else 8)
        rod((0,2.051,1.131),(0,2.079,1.131),.080,4,8)
        box((0,1.968,.709),(1.54,.114,.082),4)
    # Low rotating observation turret with closed, purely visual equipment.
    bone='Turret'
    rod((0,.275,1.624),(0,.275,1.686),.459,8,16 if lod<2 else 8)
    def oval_turret(rows,tile,n=8):
        rings([[(rx*cos(tau*(i+.5)/n),y+ry*sin(tau*(i+.5)/n),z) for i in range(n)] for z,rx,ry,y in rows],tile)
    oval_turret([(1.674,.537,.596,.28),(1.739,.549,.597,.28),(2.012,.446,.483,.315),(2.043,.397,.437,.315)] if lod<2 else [(1.674,.54,.595,.28),(2.04,.43,.48,.31)],0)
    if lod<2:
        rod((0,.350,2.045),(0,.350,2.077),.29,6,18 if not lod else 10)
        plate((0,-.224,1.841),(.31,.28,.223),6)
    rod((0,-.27,1.851),(0,-1.035,1.851),.043,4,10 if not lod else 6,r2=.033)
    if lod==0:
        rod((0,-.31,1.851),(0,-.568,1.851),.065,8,10)
        for k in [-1,1]:
            box((k*.105,.323,2.087),(.029,.157,.025),4)
        for yc in [.16,.48]:
            box((.438,yc,1.882),(.010,.102,.027),8)
    bone='Hull'
    # Front radiator grille, paired road lights, bumper and interrupted recognition band.
    if lod<2:
        box((0,-2.007,.939),(.83,.036,.166),8)
        for k in range(-4,5):box((k*.085,-2.029,.938),(.031,.029,.145),6)
        box((0,-2.062,.703),(1.57,.108,.096),4)
        for s in [-1,1]:
            box((s*.481,-1.977,.719),(.074,.21,.076),8)
            box((s*.617,-1.798,1.184),(.065,.092,.140),4)
            rod((s*.617,-1.785,1.275),(s*.617,-1.925,1.275),.108,6,12 if not lod else 8)
            rod((s*.617,-1.926,1.275),(s*.617,-1.938,1.275),.086,11,12 if not lod else 8)
        # windscreens hug the angled front plane; faces oriented toward the viewer
        def windshield(x,z,gap=0):return (x,-.78+(z-1.186)*(.295/.41)-gap,z)
        for s in [-1,1]:
            for z,h,w,tile,off in [(1.421,.115,.39,0,.009),(1.450,.036,.293,8,.014),(1.477,.024,.357,12,.019)]:
                xc=s*.236
                panel([windshield(xc-w/2,z-h/2,off),windshield(xc+w/2,z-h/2,off),windshield(xc+w/2,z+h/2,off),windshield(xc-w/2,z+h/2,off)],tile)
        for x in [-.372,-.29]:panel([(x,-1.55,1.273),(x+.046,-1.55,1.273),(x+.046,-.81,1.273),(x,-.81,1.273)],11)
        for s in [-1,1]:
            # Side access panel and angular unit flash; coordinates follow the cabin slope.
            def sidept(y,z,off):return (s*(.66-(z-1.186)*.110/.410+off),y,z)
            outline=[(-.36,1.222),(.36,1.222),(.34,1.542),(-.22,1.542),(-.36,1.43)]
            panel([sidept(y,z,.008) for y,z in outline],14)
            panel([sidept(y,z,.014) for y,z in [(-.224,1.445),(.201,1.445),(.201,1.496),(-.224,1.496)]],8)
            for yc in [-.18,.015]:
                panel([sidept(yc+dy,1.255+dz,.014) for dy,dz in [(0,.045),(.104,.153),(.151,.128),(.044,.014)]],15)
        for i in range(5):box((.22,-1.38+i*.103,1.28),(.36,.044,.024),14)
    if lod==0:
        # Shallow embossed bonnet seam and hinged deck access.
        box((0,-1.18,1.275),(.019,.94,.012),6)
        for s in [-1,1]:
            plate((s*.762,.44,1.021),(.23,.65,.195),1)
            for yc in [.23,.65]:box((s*.878,yc,1.025),(.013,.034,.151),2)
            for yc in [-.332,.322]:
                a=sidept(yc,1.255,.022);b=sidept(yc,1.359,.022)
                # sidept captures s, giving mirrored side hinges.
                rod(a,b,.016,4,6)
            box((s*.725,.833,1.011),(.045,.215,.041),4)
        # Rolled canvas on the rear deck with contrasting retaining straps.
        for a,b,r,tile in [(-.527,.527,.124,12),(-.326,-.27,.128,2),(.27,.326,.128,2)]:
            rod((a,1.551,1.306),(b,1.551,1.306),r,tile,12)
        for s in [-1,1]:
            rod((s*.528,1.551,1.306),(s*.533,1.551,1.306),.080,1,12)
            rod((s*.533,1.551,1.306),(s*.536,1.551,1.306),.047,12,10)
        for s in [-1,1]:
            box((s*.61,1.905,.935),(.122,.032,.066),2)
        # Roof marking made from two offset bars stays visible in the map camera.
        bone='Turret'
        for k in [0,.079]:panel([(-.187,.158+k,2.079),(.064,.158+k,2.079),(.127,.195+k,2.079),(-.124,.195+k,2.079)],15)
        bone='Hull'
    if lod<2:
        # Flexible signal whip is carried in its own bone for suspension follow-through.
        rod((-.483,.862,1.606),(-.483,.862,1.703),.048,8,8)
        base['Whip']=((-.483,.862,1.69),'Hull');bone='Whip'
        rod((-.483,.862,1.69),(-.491,.99,2.412),.015,4,6,r2=.009)
    bone='Hull'
# Single indexed primitive and UV coordinates into the existing Ironfronts material array.
mesh=bpy.data.meshes.new('Scout car surface');mesh.from_pydata(vs,[],fs);mesh.update()
obj=bpy.data.objects.new('Armored car LOD '+str(lod),mesh);S.collection.objects.link(obj)
uv=mesh.uv_layers.new(name='Ironfronts land atlas')
for poly,tile in zip(mesh.polygons,tiles):
    axes=sorted(range(3),key=lambda j:abs(poly.normal[j]))[:2]
    for li in poly.loop_indices:
        pos=mesh.vertices[mesh.loops[li].vertex_index].co
        a,b=[.5+.40*math.tanh(2.2*(pos[k]-poly.center[k])) for k in axes]
        uv.data[li].uv=((tile%4+a)/4,(tile//4+b)/4)
for name,ids in groups.items():obj.vertex_groups.new(name=name).add(ids,1,'REPLACE')
bm=bmesh.new();bm.from_mesh(mesh)
# Recalculate closed shapes; isolated painted panels are double-sided.
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(mesh);bm.free()
mat=bpy.data.materials.new('Shared land atlas');mat.use_nodes=True;nt=mat.node_tree;bs=nt.nodes.get('Principled BSDF')
def sample_atlas(name):
    im=bpy.data.images.load(str(repo/'public/models/land'/('land-'+name+'.png')))
    if name!='basecolor':im.colorspace_settings.name='Non-Color'
    im.scale(512,512);im.filepath_raw=str(out/('.preview-'+name+'.png'));im.file_format='PNG';im.save();im.pack()
    im.filepath_raw='//land-'+name+'.png'
    t=nt.nodes.new('ShaderNodeTexImage');t.image=im;return t.outputs['Color']
nt.links.new(sample_atlas('basecolor'),bs.inputs['Base Color'])
separate=nt.nodes.new('ShaderNodeSeparateColor');nt.links.new(sample_atlas('orm'),separate.inputs[0]);nt.links.new(separate.outputs['Green'],bs.inputs['Roughness']);nt.links.new(separate.outputs['Blue'],bs.inputs['Metallic'])
mesh.materials.append(mat)
animated='animated' in args
fxparts=[];effectmesh=None
if animated:exec(compile((src/'effects.py').read_text(),str(src/'effects.py'),'exec'))
arm=bpy.data.armatures.new('Scout car running gear');rig=bpy.data.objects.new('Armored car rig',arm);S.collection.objects.link(rig)
bpy.context.view_layer.objects.active=rig;rig.select_set(True);bpy.ops.object.mode_set(mode='EDIT')
for name,(p,parent) in base.items():
    eb=arm.edit_bones.new(name);eb.head=p;eb.tail=Vector(p)+Vector((0,.14,0))
    if parent:eb.parent=arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT');obj.parent=rig;mod=obj.modifiers.new('Vehicle rig','ARMATURE');mod.object=rig
mesh.calc_loop_triangles();print('TRIANGLES',lod,len(mesh.loop_triangles),flush=True)
if effectmesh is not None:
    effectmesh.parent=rig;driver=effectmesh.modifiers.new('Effect motion','ARMATURE');driver.object=rig
clipfile=src/'clips.py'
if animated:exec(compile(clipfile.read_text(),str(clipfile),'exec'))
bpy.ops.object.select_all(action='DESELECT');obj.select_set(True);rig.select_set(True);bpy.context.view_layer.objects.active=rig
if effectmesh is not None:effectmesh.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/f'armored-car-lod{lod}.glb'),export_yup=True,use_selection=True,export_animations=animated,export_animation_mode='ACTIONS',export_force_sampling=True,export_frame_range=False)
if lod==0:
    exec(compile((src/'studio.py').read_text(),str(src/'studio.py'),'exec'))
for f in out.glob('.preview-*.png'):f.unlink()
