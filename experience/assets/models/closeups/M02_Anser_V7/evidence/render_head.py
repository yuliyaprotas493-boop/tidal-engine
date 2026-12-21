import bpy,sys
from pathlib import Path
from mathutils import Vector
file,out=sys.argv[sys.argv.index('--')+1:];out=Path(out);out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=file)
s=bpy.context.scene
rig=next(o for o in s.objects if o.type=='ARMATURE');rig.animation_data_clear()
s.render.engine='CYCLES';s.cycles.samples=48;s.cycles.use_denoising=False
s.render.resolution_x=900;s.render.resolution_y=670;s.render.resolution_percentage=100
s.render.image_settings.file_format='PNG';s.view_settings.view_transform='AgX'
world=bpy.data.worlds.new('Neutral daylight');world.use_nodes=True;s.world=world
world.node_tree.nodes.get('Background').inputs[0].default_value=(.17,.17,.17,1)
world.node_tree.nodes.get('Background').inputs[1].default_value=.6
target=Vector((0,.350,.137))
def light(pos,w,diam):
 l=bpy.data.lights.new('Neutral softbox','AREA');l.energy=w;l.shape='DISK';l.size=diam
 o=bpy.data.objects.new(l.name,l);s.collection.objects.link(o);o.location=target+Vector(pos);o.rotation_euler=(target-o.location).to_track_quat('-Z','Y').to_euler()
light((.25,.13,.34),7,.30);light((-.19,.17,.18),2.8,.30)
bpy.ops.object.camera_add()
cam=bpy.context.object;s.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=.178
for name,angle in [('profile',(1,.02,.035)),('threequarters',(.78,.62,.125))]:
 cam.location=target+Vector(angle).normalized()*.51
 cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
 s.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)

clay=bpy.data.materials.new('Geometry only');clay.use_nodes=True
b=clay.node_tree.nodes.get('Principled BSDF');b.inputs['Base Color'].default_value=(.32,.32,.32,1);b.inputs['Roughness'].default_value=.76
bpy.context.view_layer.material_override=clay
cam.location=target+Vector((.94,.42,.08)).normalized()*.51
cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
s.render.filepath=str(out/'clay.png');bpy.ops.render.render(write_still=True)
