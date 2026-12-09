"""Render the actual coordinated GLB; vegetation and paving are presentation only."""
import sys, math, random, json
from pathlib import Path
from collections import defaultdict
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
import lighting as L
import surfaces
argv=sys.argv[sys.argv.index('--')+1:]
path,dest=map(Path,argv[:2]); ratio=float(argv[2]) if len(argv)>2 else 1.58
width=int(argv[3]) if len(argv)>3 else 1440
samples=int(argv[4]) if len(argv)>4 else 44
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(path.resolve()))
sc=bpy.context.scene
spec=json.loads(Path(argv[6]).read_text()) if len(argv)>6 else None
L.fx={};L.fields=defaultdict(lambda:([],[]));L.rng=rng=random.Random(64)
finishes=dict(stone=('residential-brick',(201,182,164)),roof=('residential-shingle',(44,47,49)),trim=('concrete',(220,208,186)),siding=('residential-lap',(219,210,194)),metal=('metalwork',(35,33,31)),garagecoat=('garage-enamel',(51,47,41)),glass=('low-e-glass',(39,43,36)))
for ob in list(sc.objects):
 if ob.type!='MESH':continue
 for slot in ob.material_slots:
  if not slot.material:continue
  k=slot.material.name.split('.')[0]
  if k in surfaces.SCANS or k=='glass':continue
  if k in finishes:slot.material=L.mat(*finishes[k])
# A modest low-e coating adds the angle-dependent blue/green exterior
# reflection while retaining the physical transmitted component.
if glass:=bpy.data.materials.get('glass'):
 bs=glass.node_tree.nodes.get('Principled BSDF')
 bs.inputs['Coat Weight'].default_value=.52;bs.inputs['Coat IOR'].default_value=1.69
 bs.inputs['Coat Roughness'].default_value=.075
 bs.inputs['Coat Tint'].default_value=(.86,.94,1.0,1.0)
 nt=glass.node_tree;layer=nt.nodes.new('ShaderNodeBsdfAnisotropic')
 layer.inputs['Color'].default_value=(.68,.83,.95,1)
 layer.inputs['Roughness'].default_value=.067
 mix=nt.nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=.21
 nt.links.new(bs.outputs['BSDF'],mix.inputs[1]);nt.links.new(layer.outputs[0],mix.inputs[2])
 nt.links.new(mix.outputs[0],nt.nodes.get('Material Output').inputs['Surface'])
def shader(k):
 return L.mat(*finishes[k]).node_tree.nodes.get('Principled BSDF')
shader('garagecoat').inputs['Roughness'].default_value=.46
shader('garagecoat').inputs['Coat Weight'].default_value=.16
L.pad('grass',(105,129,60),-105,-105,220,220,z=-.039,thick=.25)
# Pavers and entry treads already exist in the GLB. No renderer-only drive.
def flowers(x,y,z,r,amount):
 for j in range(amount):
  a=rng.random()*math.tau; u=rng.uniform(0,1);t=math.sqrt(1-u*u)*r*rng.uniform(.77,1.04)
  A=x+math.cos(a)*t; B=y+math.sin(a)*t;Z=z+u*r*.8
  q=rng.random()*math.tau
  size=rng.uniform(.018,.042);tone=rng.choice([(222,220,194),(245,232,210),(200,208,170)])
  L.patch('petal',tone,[(A-size,B,Z),(A,B-size,Z+.018),(A+size,B,Z),(A,B+size,Z+.012)])
def bed(x,y,rx,ry):
 poly=[(x+rx*math.cos(i*math.tau/24),y+ry*math.sin(i*math.tau/24),-.028) for i in range(24)]
 L.patch('soil',(82,59,43),poly)
def shrub(x,y,r,plant=False):
 bed(x,y,r*1.38,r*1.1)
 L.leaves(x,y,r*.58,r,1180,.037)
 if plant:flowers(x,y,r*.60,r*.87,190)
def evergreen(x,y,h):
 bed(x,y,h*.29,h*.24)
 L.taper((x,y,0),(x+.03,y,h),h*.045,h*.009)
 for i in range(8):
  f=i/8
  L.leaves(x,y,h*(.29+f*.65),h*(.205-.181*f),650,.031)
def tree(x,y,h,r,detail=1):
 # Limit distant canopy geometry; close shrubs and window reflections use separate dressing.
 detail*=.54
 L.taper((x,y,-.035),(x+.11,y,h*.72),h*.018,h*.007)
 for i in range(13):
  a=i*2.4;z=h*(.42+.53*i/12);rr=r*(.78-.39*i/12)
  P=(x+math.cos(a)*rr,y+math.sin(a)*rr,z)
  L.taper((x,y,z*.68),P,h*.006,h*.0017)
  L.leaves(*P,r*(.59-.19*i/12),int(1850*detail),r*.040)
 L.leaves(x,y,h*.91,r*.47,int(1650*detail),r*.041)
for i in range(13):tree(-7+4.55*i,4+rng.uniform(0,7),rng.uniform(8,12),rng.uniform(2.2,3.75))
# Fill the street-side view behind the building with a varied tree line
# rather than a flat artificial line between lawn and sky.
for k in range(14):
 X=-4+k*4.0;Y=14.7+(k%4)*2.15
 tree(X,Y,8.3+1.3*(k%4),3.50+.41*(k%3),.47)
# Foliage behind the street camera is also present in the reflected view.
for X,Y,H,R in [(45.2,-3.6,12.7,4.6),(47.7,-1.6,14.1,5.1),(43.8,17.0,14.1,4.3),(44.8,21.8,10.7,4.6),(43.1,13.8,7.7,3.6)]:
 tree(X,Y,H,R,.69)
for X,Y,H,R in [(38,1.5,11,4.3),(39,-6,10,4.5),(36.2,-5.6,8.6,3.55),(39,-16.5,8,3.9),(32.9,-22.6,10.5,4.7)]:
 tree(X,Y,H,R)
for x in range(-3,17):shrub(x,-15.1,rng.uniform(.34,.67),x%2==0)
for x,y,r in [(16.91,-12.71,.52),(16.82,-13.23,.43),(17.09,-14.50,.68),(17.72,-14.50,.52),(24.5,-7.75,.64),
              (25.72,-6.65,.67),(26.65,-5.75,.56),(26.75,-4.89,.55),(27.05,-3.95,.63),(27.08,-3.02,.57)]:
 shrub(x,y,r,True)
tree(18.6,-16.95,4.2,1.53)
for x,y,r in [(16.9,-13.6,.63),(17,-11.7,.48),(17.4,-10.3,.50),(25,-7.05,.56),(26.3,-6.92,.64),(26.3,-5.3,.7),(26.75,-3.75,.55),(26.28,-2.15,.56),(26.4,-.98,.52),(25.1,-7.74,.56),(25.43,-8.03,.45),(16.8,-7.7,.47),(15.9,-16.1,.58)]:shrub(x,y,r,True)
for x,y,r in [(28.7,-19.35,.64),(27.83,-18.9,.54),(28.20,-18.6,.52),(27.65,-18.37,.51),(27.45,-18.21,.40)]:
 shrub(x,y,r,True)
tree(37.6,-25.4,9.3,2.96)
for x,y,h in [(16.93,-14.23,2.64),(17.04,-11.06,2.17),(25.7,-7.42,2.5),(26.41,-4.65,2.21),(26.40,-1.17,2.5),(16.31,-10.04,1.10)]:evergreen(x,y,h)
if spec:
 # A room seen through the glazing has physical depth and a darker far
 # surface. This removes the impression of a frosted, opaque gray pane.
 for e in spec['elevations']:
  for o in e['openings']:
   if o.get('referenceFeature') not in ('livingLower','livingUpper','garageSide'):continue
   a,b=e['a'],e['b'];mid=a[1]-(o['offsetFt']+o['widthFt']/2)
   x=(a[0]-1.66)*.3048;y=mid*.3048;w=(o['widthFt']/2+.38)*.3048
   z=(e['bottomFt']+o['sillFt']-.35)*.3048;h=(o['heightFt']+.71)*.3048
   L.patch('room falloff',(51,47,39),[(x,y-w,z),(x,y+w,z),(x,y+w,z+h),(x,y-w,z+h)])
 g=spec['dormer'];x=(g['frontXFt']-2.08)*.3048;y=g['yardCenterFt']*.3048;w=g['faceSpanFt']*.1524
 z=(g['glassSillFt']-.4)*.3048;h=(g['glassHeightFt']+.8)*.3048
 L.patch('room falloff',(43,41,37),[(x,y-w,z),(x,y+w,z),(x,y+w,z+h),(x,y-w,z+h)])
 from intake import inside
 outline=spec['driveway']['pointsFt'];m=.3048
 poly=[(x*m,y*m) for x,y in outline]
 turf_rng=random.Random(117)
 for n in range(52000):
  x=turf_rng.uniform(16.8,38.6);y=turf_rng.uniform(-20.2,-6.8)
  if inside(x,y,poly) or inside(x/m,y/m,spec['levels'][0]['outlineFt']):continue
  if any(math.hypot(x-a,y-b)<r*.83 for a,b,r in [(27.5,-18.8,.70),(27.5,-18.2,.56),(17.5,-14.2,.72),(26.75,-4.5,.68)]):continue
  z=-.039;h=turf_rng.uniform(.018,.06);w=turf_rng.uniform(.002,.007)
  ang=turf_rng.random()*math.tau;di=.017
  dx,dy=math.cos(ang),math.sin(ang)
  c=turf_rng.choice([(73,97,35),(97,118,48),(101,126,51),(124,142,67),(79,105,40),(109,142,59)])
  L.patch('grass blade',c,[(x-dy*w,y+dx*w,z),(x+dy*w,y-dx*w,z),(x+dx*di,y+dy*di,z+h)])
L.finish_scene(sc,L.fields,rich=True)
L.fields.clear()
# Captured daylight gives coherent sky, indirect light, and glass reflections.
world=sc.world.node_tree;nodes=world.nodes;links=world.links
env=nodes.new('ShaderNodeTexEnvironment');env.image=surfaces.image('daylight.hdr')
coords=nodes.new('ShaderNodeTexCoord')
rotate=nodes.new('ShaderNodeVectorRotate');rotate.rotation_type='Z_AXIS';rotate.inputs['Angle'].default_value=2.23
links.new(coords.outputs['Generated'],rotate.inputs['Vector']);links.new(rotate.outputs['Vector'],env.inputs['Vector'])
day=nodes.new('ShaderNodeBackground');day.inputs['Strength'].default_value=.80
seen=nodes.new('ShaderNodeBackground');seen.inputs['Strength'].default_value=1.16
links.new(env.outputs['Color'],day.inputs['Color'])
hue=nodes.new('ShaderNodeHueSaturation');hue.inputs['Saturation'].default_value=1.35
links.new(env.outputs['Color'],hue.inputs['Color'])
sky_tint=nodes.new('ShaderNodeMixRGB');sky_tint.blend_type='MULTIPLY';sky_tint.inputs[0].default_value=.72
sky_tint.inputs[2].default_value=(.65,.90,1.14,1)
links.new(hue.outputs['Color'],sky_tint.inputs[1]);links.new(sky_tint.outputs[0],seen.inputs['Color'])
lp=nodes.new('ShaderNodeLightPath');mixer=nodes.new('ShaderNodeMixShader')
links.new(lp.outputs['Is Camera Ray'],mixer.inputs[0]);links.new(day.outputs[0],mixer.inputs[1]);links.new(seen.outputs[0],mixer.inputs[2])
links.new(mixer.outputs[0],nodes.get('World Output').inputs['Surface'])
# Leaves scatter light on thin surfaces rather than reading as black confetti.
for mat in bpy.data.materials:
 if not mat.name.startswith('leaf('):continue
 nt=mat.node_tree;bs=nt.nodes.get('Principled BSDF');col=bs.inputs['Base Color'].default_value
 bs.inputs['Base Color'].default_value=(col[0]*1.22,col[1]*1.19,col[2]*.94,1.)
 bs.inputs['Roughness'].default_value=.72
 bs.inputs['Sheen Weight'].default_value=.17
 tr=nt.nodes.new('ShaderNodeBsdfTranslucent');tr.inputs[0].default_value=bs.inputs['Base Color'].default_value
 mix=nt.nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=.37
 nt.links.new(bs.outputs[0],mix.inputs[1]);nt.links.new(tr.outputs[0],mix.inputs[2]);nt.links.new(mix.outputs[0],nt.nodes.get('Material Output').inputs['Surface'])
if len(argv)>5:
 asset=Path(argv[5])
 if asset.exists():
  for m in bpy.data.materials:
   if not m.use_nodes or not m.name.startswith('grass('):continue
   nt=m.node_tree
   co=nt.nodes.new('ShaderNodeTexCoord')
   scale=nt.nodes.new('ShaderNodeVectorMath');scale.operation='SCALE';scale.inputs['Scale'].default_value=.72
   nt.links.new(co.outputs['Object'],scale.inputs[0])
   img=nt.nodes.new('ShaderNodeTexImage');img.image=bpy.data.images.load(str(asset.resolve()))
   nt.links.new(scale.outputs[0],img.inputs['Vector'])
   mix=nt.nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1.0
   nt.links.new(img.outputs[0],mix.inputs[1]);mix.inputs[2].default_value=(.173,.285,.055,1)
   bs=nt.nodes.get('Principled BSDF')
   normal=nt.nodes.new('ShaderNodeTexImage');normal.image=surfaces.image('mown-grass_n.jpg',True)
   nt.links.new(scale.outputs[0],normal.inputs['Vector'])
   intensity=nt.nodes.new('ShaderNodeRGBToBW');nt.links.new(normal.outputs['Color'],intensity.inputs['Color'])
   rough=nt.nodes.new('ShaderNodeBump');rough.inputs['Strength'].default_value=.32;rough.inputs['Distance'].default_value=.016
   nt.links.new(intensity.outputs[0],rough.inputs['Height']);nt.links.new(rough.outputs[0],bs.inputs['Normal'])
   tex=nt.nodes.new('ShaderNodeTexWave');tex.wave_type='BANDS';tex.bands_direction='Y';tex.inputs['Scale'].default_value=.64
   tex.inputs['Distortion'].default_value=.21;nt.links.new(co.outputs['Object'],tex.inputs['Vector'])
   band=nt.nodes.new('ShaderNodeValToRGB');band.color_ramp.elements[0].color=(.69,.74,.53,1);band.color_ramp.elements[1].color=(1,.97,.83,1)
   nt.links.new(tex.outputs['Fac'],band.inputs[0])
   turf=nt.nodes.new('ShaderNodeMixRGB');turf.blend_type='MULTIPLY';turf.inputs[0].default_value=.52
   nt.links.new(mix.outputs[0],turf.inputs[1]);nt.links.new(band.outputs[0],turf.inputs[2]);nt.links.new(turf.outputs[0],bs.inputs['Base Color'])
sun=bpy.data.lights.new('Warm midday sun','SUN');sun.energy=3.02;sun.angle=.041;sun.color=(1,.92,.77)
ob=bpy.data.objects.new('Warm midday sun',sun);sc.collection.objects.link(ob)
ob.rotation_euler=Vector((-.85,1.09,-1.11)).to_track_quat('-Z','Y').to_euler()
cam=bpy.data.cameras.new('Eye-height Warwick review')
ob=bpy.data.objects.new(cam.name,cam);sc.collection.objects.link(ob);sc.camera=ob
if spec:
 c=spec['camera'];W,H=c['referenceSizePixels'];cx,cy=c['principalPixels']
 yaw,pitch=c['yawRad'],c['pitchRad']
 cam.lens=cam.sensor_width*c['focalPixels']/W
 cam.shift_x=(W/2-cx)/W;cam.shift_y=(cy-H/2)/W
 ob.location=Vector([.3048*q for q in c['locationFt']])
 toward=Vector((math.cos(yaw)*math.cos(pitch),math.sin(yaw)*math.cos(pitch),math.sin(pitch)))
 ob.rotation_euler=toward.to_track_quat('-Z','Y').to_euler()
else:
 center=Vector((15.4,-7.2,4.05))
 ob.location=center+Vector((ratio,-1,-.105)).normalized()*32.8
 ob.rotation_euler=(center-ob.location).to_track_quat('-Z','Y').to_euler()
 cam.lens=39;cam.shift_y=.025
cam.clip_end=270
sc.render.engine='CYCLES';sc.cycles.samples=samples;sc.cycles.use_denoising=False;sc.cycles.adaptive_threshold=.038;sc.cycles.max_bounces=5
sc.render.resolution_x=width;sc.render.resolution_y=round(width*572/768);sc.render.resolution_percentage=100
sc.render.image_settings.file_format='JPEG';sc.render.image_settings.quality=95
sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast';sc.view_settings.exposure=.38
sc.render.filepath=str(dest.resolve())
bpy.ops.render.render(write_still=True)
