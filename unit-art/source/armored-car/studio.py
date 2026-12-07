def aim(o,p):o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
studio=bpy.data.collections.new('Review studio');S.collection.children.link(studio)
def lamp(name,p,w,size,col):
    d=bpy.data.lights.new(name,'AREA');d.energy=w;d.shape='DISK';d.size=size;d.color=col
    o=bpy.data.objects.new(name,d);studio.objects.link(o);o.location=p;aim(o,(0,0,.8))
lamp('Large window',(-4,-5,7),1100,5,(1,.91,.77));lamp('Soft fill',(4,-2,4.7),580,4,(.81,.92,1));lamp('Rear rim',(2,5,5),1100,4,(1,.94,.80))
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.008));ground=bpy.context.object;ground.name='Studio floor';ground.users_collection[0].objects.unlink(ground);studio.objects.link(ground)
m=bpy.data.materials.new('Warm grey');m.diffuse_color=(.30,.32,.28,1);ground.data.materials.append(m)
S.world=bpy.data.worlds.new('Soft daylight');S.world.color=(.36,)*3
cam=bpy.data.objects.new('Scout portrait',bpy.data.cameras.new('Scout portrait'));studio.objects.link(cam);S.camera=cam;cam.data.type='ORTHO'
def camera(pos,scale):
    cam.location=pos;aim(cam,(0,-.07,1.08));cam.data.ortho_scale=scale
camera((4.9,-6.5,4.0),5.24)
S.render.engine='CYCLES';S.cycles.samples=10 if draft else 36;S.cycles.use_denoising=False;S.render.resolution_x=720 if draft else 1040;S.render.resolution_y=480 if draft else 720;S.render.resolution_percentage=100
S.view_settings.view_transform='AgX';S.render.image_settings.file_format='PNG';S.render.filepath='//portrait.png'
bpy.ops.object.select_all(action='DESELECT');obj.select_set(True);bpy.context.view_layer.objects.active=obj;rig.hide_set(True)
for area in bpy.context.screen.areas:
    if area.type=='VIEW_3D':area.spaces.active.region_3d.view_perspective='CAMERA';area.spaces.active.shading.color_type='TEXTURE';area.spaces.active.overlay.show_overlays=False
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(out/'armored-car.blend'),compress=True)
if 'skip-render' not in args:
    S.render.filepath=str(out/'portrait.png');bpy.ops.render.render(write_still=True)
    if not draft:
        camera((-4.3,5.3,3.5),5.35);S.render.resolution_x=710;S.render.resolution_y=490;S.render.filepath=str(out/'rear.png');bpy.ops.render.render(write_still=True)
