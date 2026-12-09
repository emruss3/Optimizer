"""Render the actual coordinated GLB; vegetation and paving are presentation only."""
import sys, math, random, json
from pathlib import Path
from collections import defaultdict
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
import lighting as L
import surfaces
import warwick_finish
from photo_fit import PhotoCamera
argv=sys.argv[sys.argv.index('--')+1:]
path,dest=map(Path,argv[:2]); ratio=float(argv[2]) if len(argv)>2 else 1.58
width=int(argv[3]) if len(argv)>3 else 1440
samples=int(argv[4]) if len(argv)>4 else 44
entry_detail=len(argv)>7 and argv[7]=='entry-detail'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(path.resolve()))
sc=bpy.context.scene
spec=json.loads(Path(argv[6]).read_text()) if len(argv)>6 else None
preset=spec["presentation"] if spec else {}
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
 bs.inputs['Coat Weight'].default_value=.25;bs.inputs['Coat IOR'].default_value=1.69
 bs.inputs['Coat Roughness'].default_value=.041
 bs.inputs['Coat Tint'].default_value=(.98,1.0,.91,1.0)
 nt=glass.node_tree;layer=nt.nodes.new('ShaderNodeBsdfAnisotropic')
 layer.inputs['Color'].default_value=(.40,.43,.29,1)
 layer.inputs['Roughness'].default_value=.038
 mix=nt.nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=.24
 nt.links.new(bs.outputs['BSDF'],mix.inputs[1]);nt.links.new(layer.outputs[0],mix.inputs[2])
 nt.links.new(mix.outputs[0],nt.nodes.get('Material Output').inputs['Surface'])
 if spec:
  warwick_finish.dormer_optics(bpy,glass,surfaces,preset)
  warwick_finish.entry_optics(bpy,glass,spec,sc)
def shader(k):
 return L.mat(*finishes[k]).node_tree.nodes.get('Principled BSDF')
shader('garagecoat').inputs['Roughness'].default_value=.46
shader('garagecoat').inputs['Coat Weight'].default_value=.16
L.pad('grass',(105,129,60),-105,-105,220,220,z=-.039,thick=.25)
# Pavers and entry treads already exist in the GLB. No renderer-only drive.
def tree(x,y,h,r,detail=1,palette=None):
 # Limit distant canopy geometry; close shrubs and window reflections use separate dressing.
 detail*=.17 if entry_detail else .54
 L.taper((x,y,-.035),(x+.11,y,h*.72),h*.018,h*.007)
 for i in range(13):
  a=i*2.4;z=h*(.42+.53*i/12);rr=r*(.78-.39*i/12)
  P=(x+math.cos(a)*rr,y+math.sin(a)*rr,z)
  L.taper((x,y,z*.68),P,h*.006,h*.0017)
  L.leaves(*P,r*(.59-.19*i/12),int(1850*detail),r*.040,palette)
 L.leaves(x,y,h*.91,r*.47,int(1650*detail),r*.041,palette)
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
# Large left-edge tree stays out of the entry and driveway view.
tree(36.7,-26.3,11.4,3.35,.75)
# A foreground canopy and understory on the camera-left edge replace the
# exposed horizon, but leave the measured front elevation unobstructed.
tree(16.55,-19.3,9.35,3.3,.78)

tree(24.8,8.0,7.65,3.55,.62)
# Layer the right horizon with a lower, softer distant canopy rather
# than allowing the planar grade to meet the sky behind the side lawn.
for X,Y,H,R in [(15,24,7.7,3.1),(14,30,6.3,3.4),(12,36,8.9,3.7),(19,41,8.8,3.45),(20,47,7.2,3.9)]:
 tree(X,Y,H,R,.41)


# Sunlit broadleaf crowns in the physical reflection directions of the
# west-facing glass. They are ordinary scene geometry, not window decals.
scene_fields=L.fields
L.fields=defaultdict(lambda:([],[]))
for X,Y,H,R in [(23.3,-9.1,6.65,2.75),(29,-7.7,8.0,3.1),(32.4,1.1,9.7,3.5),(30.1,3.9,7.5,3.3),(37.6,4.2,12.8,3.6)]:
 tree(X,Y,H,R,.61)
for ob in L.emit_meshes(sc,L.fields):
 ob.name='Off-camera reflection grove / '+ob.name
 ob.visible_camera=False
 ob.visible_shadow=False
 ob.visible_diffuse=False
L.fields=scene_fields
# A layered neighborhood tree line closes the far lawn horizon.
for X,Y,H,R in [(48,13,9,3.8),(48,1,8,3.9),(47,-9,10,4.1),(54,-3,9,4.5),(61,7,10,4.2),(25,26,11,4.5)]:
 tree(X,Y,H,R,.37)

stripe_normal=(0,1,0)
if spec:
 from intake import inside
 stage_view=PhotoCamera(spec['camera'])
 metre=.3048
 if not entry_detail:stripe_normal=warwick_finish.landscape(spec,stage_view,tree,inside)
 ds=spec['portico']['doorStoop'];a,b=ds['spanXFt']
 for x,y in [((a-.40)*metre,(ds['wallYFt']-.51)*metre),((b+.40)*metre,(ds['wallYFt']-.50)*metre)]:
  L.taper((x,y,-.035),(x,y,.36),.135,.191,'limestone planter',(219,212,191))
  L.leaves(x,y,.46,.22,500,.032)
 # A room seen through the glazing has physical depth and a darker far
 # surface. This removes the impression of a frosted, opaque gray pane.
 for e in spec['elevations']:
  for o in e['openings']:
   if o.get('referenceFeature') not in ('livingLower','livingUpper','garageSide'):continue
   unit=o.get('projectingSash',o)
   a,b=e['a'],e['b'];mid=a[1]-(unit['offsetFt']+unit['widthFt']/2)
   x=(a[0]-1.66)*.3048;y=mid*.3048;w=(unit['widthFt']/2+.38)*.3048
   z=(e['bottomFt']+o['sillFt']-.35)*.3048;h=(o['heightFt']+.71)*.3048
   L.patch('room falloff',(23,22,18),[(x,y-w,z),(x,y+w,z),(x,y+w,z+h),(x,y-w,z+h)])
 g=spec['dormer'];x=(g['frontXFt']-2.08)*.3048;y=g['yardCenterFt']*.3048;w=g['faceSpanFt']*.1524
 z=(g['glassSillFt']-.4)*.3048;h=(g['glassHeightFt']+.8)*.3048
 L.patch('room falloff',(25,24,18),[(x,y-w,z),(x,y+w,z),(x,y+w,z+h),(x,y-w,z+h)])
 from intake import inside
 outline=spec['driveway']['pointsFt'];m=.3048
 poly=[(x*m,y*m) for x,y in outline]
 walk=[(x*m,y*m) for x,y in spec['portico']['courtWalkFt']]
 turf_rng=random.Random(117)
 for n in range(4900 if entry_detail else 52000):
  x=turf_rng.uniform(16.8,38.6);y=turf_rng.uniform(-20.2,-6.8)
  if inside(x,y,poly) or inside(x,y,walk) or inside(x/m,y/m,spec['levels'][0]['outlineFt']):continue
  if any(math.hypot(x-a,y-b)<r*.83 for a,b,r in [(27.5,-18.8,.70),(27.5,-18.2,.56),(17.5,-14.2,.72),(26.75,-4.5,.68)]):continue
  z=-.039;h=turf_rng.uniform(.012,.034);w=turf_rng.uniform(.0015,.0046)
  ang=turf_rng.random()*math.tau;di=.017
  dx,dy=math.cos(ang),math.sin(ang)
  c=turf_rng.choice([(87,109,36),(99,123,41),(105,131,46),(125,145,53),(92,112,39),(110,139,53)])
  L.patch('grass blade',c,[(x-dy*w,y+dx*w,z),(x+dy*w,y-dx*w,z),(x+dx*di,y+dy*di,z+h)])
L.finish_scene(sc,L.fields,rich=True)
L.fields.clear()
# Captured daylight gives coherent sky, indirect light, and glass reflections.
world=sc.world.node_tree;nodes=world.nodes;links=world.links
env=nodes.new('ShaderNodeTexEnvironment');env.image=surfaces.image('daylight.hdr')
coords=nodes.new('ShaderNodeTexCoord')
rotate=nodes.new('ShaderNodeVectorRotate');rotate.rotation_type='Z_AXIS';rotate.inputs['Angle'].default_value=2.23
links.new(coords.outputs['Generated'],rotate.inputs['Vector']);links.new(rotate.outputs['Vector'],env.inputs['Vector'])
day=nodes.new('ShaderNodeBackground');day.inputs['Strength'].default_value=preset.get('ambientPower',.62)
seen=nodes.new('ShaderNodeBackground');seen.inputs['Strength'].default_value=preset.get('skyPower',1.)
links.new(env.outputs['Color'],day.inputs['Color'])
# Captured cloud structure over a clear blue camera atmosphere. Leave the
# high-dynamic-range environment ungraded for bounce and specular rays.
bright=nodes.new('ShaderNodeRGBToBW');links.new(env.outputs['Color'],bright.inputs[0])
cloud=nodes.new('ShaderNodeMapRange')
cloud.inputs['From Min'].default_value=.38;cloud.inputs['From Max'].default_value=.86
links.new(bright.outputs[0],cloud.inputs[0])
sky=nodes.new('ShaderNodeMixRGB')
sky.inputs[1].default_value=(.050,.212,.737,1)
sky.inputs[2].default_value=(.84,.94,1.12,1)
links.new(cloud.outputs[0],sky.inputs[0])
links.new(sky.outputs[0],seen.inputs['Color'])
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
   nt.links.new(img.outputs[0],mix.inputs[1]);mix.inputs[2].default_value=(*preset.get('turfTint',(.208,.365,.073)),1)
   bs=nt.nodes.get('Principled BSDF')
   normal=nt.nodes.new('ShaderNodeTexImage');normal.image=surfaces.image('mown-grass_n.jpg',True)
   nt.links.new(scale.outputs[0],normal.inputs['Vector'])
   intensity=nt.nodes.new('ShaderNodeRGBToBW');nt.links.new(normal.outputs['Color'],intensity.inputs['Color'])
   rough=nt.nodes.new('ShaderNodeBump');rough.inputs['Strength'].default_value=.32;rough.inputs['Distance'].default_value=.016
   nt.links.new(intensity.outputs[0],rough.inputs['Height']);nt.links.new(rough.outputs[0],bs.inputs['Normal'])
   tex=nt.nodes.new('ShaderNodeTexWave');tex.wave_type='BANDS';tex.bands_direction='X';tex.inputs['Scale'].default_value=1.08
   normal_dot=nt.nodes.new('ShaderNodeVectorMath');normal_dot.operation='DOT_PRODUCT'
   normal_dot.inputs[1].default_value=stripe_normal
   nt.links.new(co.outputs['Object'],normal_dot.inputs[0])
   stripe_vec=nt.nodes.new('ShaderNodeCombineXYZ')
   nt.links.new(normal_dot.outputs['Value'],stripe_vec.inputs[0])
   tex.inputs['Distortion'].default_value=.075;nt.links.new(stripe_vec.outputs[0],tex.inputs['Vector'])
   band=nt.nodes.new('ShaderNodeValToRGB');band.color_ramp.elements[0].color=(.62,.72,.49,1);band.color_ramp.elements[1].color=(1.05,1.06,.93,1)
   nt.links.new(tex.outputs['Fac'],band.inputs[0])
   turf=nt.nodes.new('ShaderNodeMixRGB');turf.blend_type='MULTIPLY';turf.inputs[0].default_value=.72
   nt.links.new(mix.outputs[0],turf.inputs[1]);nt.links.new(band.outputs[0],turf.inputs[2]);nt.links.new(turf.outputs[0],bs.inputs['Base Color'])
sun=bpy.data.lights.new('Warm midday sun','SUN');sun.energy=preset.get('sunPower',3.8);sun.angle=.035;sun.color=(1,.943,.84)
ob=bpy.data.objects.new('Warm midday sun',sun);sc.collection.objects.link(ob)
ob.rotation_euler=Vector(preset.get('sunTravel',(-.72,1.18,-1.52))).to_track_quat('-Z','Y').to_euler()
if preset.get('bounceFillWatts'):
 # Broad reflected forecourt light at the neutral side of the lighting rig.
 panel=bpy.data.lights.new('Forecourt sky bounce','AREA')
 panel.energy=preset['bounceFillWatts'];panel.shape='DISK';panel.size=12
 panel.color=(1,.965,.91)
 fill=bpy.data.objects.new('Forecourt sky bounce',panel)
 sc.collection.objects.link(fill);fill.location=(32.1,-16.8,8.7)
 fill.rotation_euler=Vector((-.24,.16,-1)).to_track_quat('-Z','Y').to_euler()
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
if spec and entry_detail:
 portal=spec['portico'];ds=portal['doorStoop']
 xc=sum(ds['spanXFt'])/2;yc=ds['wallYFt']
 ob.location=Vector((xc+6.5,yc-20.8,5.1))*.3048
 subject=Vector((portal['wallXFt']+1.35,yc-4.55,4.6))*.3048
 ob.rotation_euler=(subject-ob.location).to_track_quat('-Z','Y').to_euler()
 cam.lens=51
 cam.shift_x=cam.shift_y=0
cam.clip_end=270
sc.render.engine='CYCLES';sc.cycles.samples=samples;sc.cycles.use_denoising=False;sc.cycles.adaptive_threshold=.027;sc.cycles.max_bounces=5
sc.render.resolution_x=width;sc.render.resolution_y=round(width*572/768);sc.render.resolution_percentage=100
sc.render.image_settings.file_format='JPEG';sc.render.image_settings.quality=95
sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast';sc.view_settings.exposure=preset.get('exposure',.54)
sc.render.filepath=str(dest.resolve())
bpy.ops.render.render(write_still=True)
