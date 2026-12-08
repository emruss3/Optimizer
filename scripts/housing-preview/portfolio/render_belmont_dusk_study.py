"""Review the exact Belmont asset at eye level using a reproducible dusk scene.

blender -b --python-exit-code 1 --python render_belmont_dusk_study.py -- MODEL.glb IMAGE.jpg
This environment is a studio mock lot, not a screenshot of the parcel planner.
"""
import hashlib
import json
import math
import os
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
import lighting as env

source, output = map(Path,sys.argv[sys.argv.index('--')+1:])
revision = source.stem.rsplit('-v',1)[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
scene=bpy.context.scene
ft=.3048
env.fields=env.defaultdict(lambda:([],[]))
env.rng=env.random.Random(841)
env.fx={}
env.pad('grass',(98,112,61),-16,-24,38,50,-.027)
env.pad('concrete',(174,169,155),1.66,-8.8,5.57,9.27,.009,.150)
env.pad('concrete',(177,169,154),.21,-6.5,1.36,6.96,.009,.092)
for i in range(-8,9):
    env.pad('concrete',(172,165,156),i*1.52,-8.53,1.508,1.26,.031)
env.pad('asphalt',(83,81,78),-18,-20,40,11.44,.008)
for x,y in [(-2.6,2.8),(-1.7,1.9),(-.8,.7),(-.54,3.2),(9.53,.7),(10.6,2.7),(11.4,1.4),(13.7,3.0)]:
    env.pad('soil',(59,46,32),x-.44,y-.53,.88,1.05,-.006)
    env.leaves(x,y,.44,.53,310,.082)
for x,y,z,r in [(-3.1,3.8,6.2,2.5),(12.6,5.7,7.4,2.85),(-8,7.8,8,3.0),(17.5,8.4,7.8,2.7)]:
    env.taper((x,y,0),(x+.17,y+.12,z*.83),.14,.048)
    for i in range(12):
        a=i*2.39
        dist=env.rng.uniform(.38,.82)*r
        dx,dy=math.cos(a)*dist,math.sin(a)*dist
        h=z*env.rng.uniform(.58,1.0)
        env.taper((x,y,h*.56),(x+dx*.9,y+dy*.9,h),.041,.022)
        env.leaves(x+dx,y+dy,h,r*.33,540,.119)
env.finish_scene(scene,env.fields)
world_nodes=scene.world.node_tree.nodes
sky=next(n for n in world_nodes if n.bl_idname=='ShaderNodeTexSky')
sky.sun_elevation=.045
sky.sun_rotation=1.35
sky.dust_density=2.5
world_nodes.get('Background').inputs['Strength'].default_value=.37
ramp=next(n for n in world_nodes if n.bl_idname=='ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color=env.color(91,139,203)
ramp.color_ramp.elements[1].color=env.color(237,167,134)
ramp.color_ramp.elements[0].position=.47
ramp.color_ramp.elements[1].position=.77

# Soft remaining skylight from the open street, shared by both meshes.
fill=bpy.data.lights.new('Blue-hour street sky bounce','AREA')
fill.energy=1200
fill.color=(.78,.84,1)
fill.shape='DISK'
fill.size=12
fill_obj=bpy.data.objects.new('Blue-hour street sky bounce',fill)
scene.collection.objects.link(fill_obj)
fill_obj.location=(2.2,-8.5,9.6)
fill_obj.rotation_euler=(Vector((4.45,1.3,4.2))-fill_obj.location).to_track_quat('-Z','Y').to_euler()

def spot(name,p,t,w,angle):
    s=bpy.data.lights.new(name,'SPOT')
    s.energy=w
    s.color=(1.,.645,.328)
    s.spot_size=math.radians(angle)
    s.spot_blend=.71
    s.shadow_soft_size=.036
    o=bpy.data.objects.new(name,s);scene.collection.objects.link(o)
    o.location=Vector(p)*ft
    o.rotation_euler=(Vector(t)*ft-o.location).to_track_quat('-Z','Y').to_euler()

for x in (4.9,11.1,17.2,23.8):
    spot('Terrace ceiling illuminator',(x,3.43,23.64),(x,3.66,16.4),58,70)
for x in (6.73,10.52,14.32,18.16,21.95):
    spot('Garage soffit illuminator',(x,.80,11.48),(x,1.55,7.7),17,70)

cam=bpy.data.objects.new('Level eye-height street camera',bpy.data.cameras.new('Reference-facing perspective'))
scene.collection.objects.link(cam)
cam.location=(4.43,-19.6,1.65)
cam.rotation_euler=Vector((0,1,0)).to_track_quat('-Z','Y').to_euler()
cam.data.lens=41
cam.data.shift_y=.135
scene.camera=cam
scene.render.engine='CYCLES'
scene.render.threads_mode='FIXED'
scene.render.threads=int(os.environ.get('STUDY_THREADS','3'))
scene.cycles.samples=int(os.environ.get('STUDY_SAMPLES','14'))
scene.cycles.use_denoising=False
scene.cycles.max_bounces=6
scene.cycles.transmission_bounces=4
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.render.resolution_x=3840
scene.render.resolution_y=2560
scene.render.resolution_percentage=int(os.environ.get('STUDY_SCALE','25'))
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=96
scene.render.filepath=str(output)
bpy.ops.render.render(write_still=True)
output.with_suffix('.json').write_text(json.dumps({
    'model':source.name,'revision':revision,'model_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),
    'camera':'matched direction, level at 1.65m camera height; not photo pose calibration',
    'width':scene.render.resolution_x*scene.render.resolution_percentage//100,
    'height':scene.render.resolution_y*scene.render.resolution_percentage//100,
    'environment':'mock lot; not a live 3D parcel capture'
},indent=2)+'\n')
