"""A single skinned effects mesh per LOD with a packed puff atlas."""
from mathutils import noise
fxparts=[]
effectmesh=None
def make_effects():
    w=192;h=96
    im=bpy.data.images.new('Road dust and engine soot',width=w,height=h,alpha=True)
    pixels=[]
    for y in range(h):
        for x in range(w):
            cell=x//64
            u=((x%64+.5)/64-.5)*2;v=((y+.5)/h-.5)*2
            n=noise.noise_vector(Vector((u*2.7,v*2.7,1+cell)))[0]
            m=noise.noise_vector(Vector((u*7.2,v*7.2,4.1+cell)))[1]
            edge=max(0,min(1,(1-math.sqrt(u*u+v*v)+.25*n+.09*m)*2))
            if cell==2: color=(.33,.245,.15,1)
            else:
                g=.68+.22*n+.10*m
                tint=(.235,.244,.237) if cell==0 else (.73,.60,.415)
                color=(*(a*g for a in tint),edge*edge*(.86 if cell==0 else .7))
            pixels.extend(color)
    im.pixels.foreach_set(pixels);im.pack()
    mater=bpy.data.materials.new('Dust and smoke');mater.use_nodes=True;nt=mater.node_tree
    tex=nt.nodes.new('ShaderNodeTexImage');tex.image=im
    surface=nt.nodes.get('Principled BSDF');surface.inputs['Roughness'].default_value=1
    nt.links.new(tex.outputs['Color'],surface.inputs['Base Color']);nt.links.new(tex.outputs['Alpha'],surface.inputs['Alpha'])
    mater.surface_render_method='BLENDED'
    points=[];faces=[];coords=[];assign={}
    for kind,count in [('Soot',9 if lod==0 else 4),('Dust',8 if lod==0 else 4),('Clod',8 if lod==0 else 2)]:
        if kind=='Soot' and not globals().get('enable_soot', True):
            continue
        tile={'Soot':0,'Dust':1,'Clod':2}[kind]
        for j in range(count):
            name=f'{kind}.{j:02}';base[name]=((0,0,0),'Root');fxparts.append((name,kind,j,count))
            start=len(points)
            if kind=='Clod':
                points.extend([(-.6,-.3,-.25),(.4,-.23,-.27),(.26,.55,-.18),(-.21,.1,.52)])
                faces.extend([tuple(start+i for i in f) for f in [(0,2,1),(0,1,3),(1,2,3),(2,0,3)]])
                coords.extend([[(.5,.5)]*3 for _ in range(4)])
            else:
                for angle,tilt in [(pi*.21,.02),(pi*.71,.11),(pi*.18,1.10)]:
                    a=angle+j*.78;u=Vector((cos(a),sin(a),0));v=Vector((-sin(a)*sin(tilt),cos(a)*sin(tilt),cos(tilt)))
                    origin=len(points)
                    for dx,dy in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]:points.append(u*dx+v*dy)
                    faces.append(tuple(range(origin,origin+4)));coords.append([(.01,.01),(.99,.01),(.99,.99),(.01,.99)])
            assign[name]=(start,len(points),tile)
    me=bpy.data.meshes.new('Puff cards and earth flecks');me.from_pydata(points,[],faces);me.update();me.materials.append(mater)
    ob=bpy.data.objects.new('Z. Road effects',me);S.collection.objects.link(ob)
    uv=me.uv_layers.new(name='Packed effects')
    per_vertex={}
    for name,(a,b,tile) in assign.items():
        ob.vertex_groups.new(name=name).add(list(range(a,b)),1,'REPLACE')
        for k in range(a,b):per_vertex[k]=tile
    for p,co in zip(me.polygons,coords):
        tile=per_vertex[p.vertices[0]]
        for k,(u,v) in zip(p.loop_indices,co):uv.data[k].uv=((tile+u)/3,v)
    return ob
if lod<2:effectmesh=make_effects()
