"""Reference-calibrated daylight, forest context and planted grade; no source-photo textures."""
import math,random
from pathlib import Path
import bpy
from mathutils import Vector
from intake import inside
from photo_fit import PhotoCamera
from landscape import fall_direction,grade
A=Path(__file__).resolve().parent/'assets'
def stage(sc,j,out,w,s,L):
 rng=random.Random(91207)
 L.fx={};L.rng=rng;L.fields=__import__('collections').defaultdict(lambda:([],[]))
 xs=[-120,*[i*.5 for i in range(-20,65)],125]
 ys=[-110,*[i*.5 for i in range(-46,51)],155]
 L.add('grass',(124,150,73),[(x,y,grade(x,y)) for y in ys for x in xs],
       [(i+k*len(xs),i+1+k*len(xs),i+1+(k+1)*len(xs),i+(k+1)*len(xs))
        for k in range(len(ys)-1) for i in range(len(xs)-1)])
 # The road-cut-like warm edge in the photo is exposed soil, not a sidewalk.
 L.patch('dry soil',(153,127,82),[(x,y,grade(x,y)+.013) for x,y in
         [(-7,-.90),(-4,-1.28),(-.4,-.48),(-.5,.21),(-4,.12),(-7,-.24)]])
 L.patch('dry soil',(169,143,102),[(x,y,grade(x,y)+.014) for x,y in
         [(11.88,1.95),(15.5,1.75),(21.0,1.92),(25.0,2.53),(25.0,2.83),(16.8,2.16),(11.88,2.47)]])
 def tree(x,y,h,r,detail=.6,tint=0,slender=False):
  greens=[[(55,89,53),(76,112,64),(102,132,78),(131,155,85),(65,104,64)],
          [(84,116,62),(102,137,75),(55,98,64),(124,150,80),(157,172,104)]][tint]
  lean=rng.uniform(-.52,.52);trunk=h*(.008 if slender else .012)
  L.taper((x,y,grade(x,y)),(x+lean*.38,y-.06,h*.49),trunk,trunk*.53,'wood',(96,85,71))
  L.taper((x+lean*.38,y-.06,h*.49),(x+lean,y-.09,h*.95),trunk*.53,trunk*.16,'wood',(96,85,71))
  for i in range(14):
   t=i/13;a=i*2.4+rng.uniform(-.4,.4);z=h*(.40+.53*t)+rng.uniform(-r*.06,r*.06)
   rr=r*math.sin(math.pi*(.12+t*.80))*rng.uniform(.63,1.24)
   X,Y=x+lean*t+math.cos(a)*rr,y+math.sin(a)*rr
   L.taper((x+lean*t,y,z-r*.52),(X,Y,z),h*.0027,h*.00073,'wood',(96,85,71))
   for j in range(2):
    rad=r*(.48-.06*t)*rng.uniform(.85,1.20)
    L.leaves(X+rng.uniform(-.24,.24)*r,Y+rng.uniform(-.21,.21)*r,z+rng.uniform(-.17,.17)*r,
             rad,int(790*detail),r*rng.uniform(.030,.042),greens)
  L.leaves(x+lean,y,h-r*.36,r*.46,int(1900*detail),r*.038,greens)
 for i in range(13):
  x=-9.5+i*2.30
  if -.1<x<12.5:continue
  for y in (3.7,11.2):
   for k in range(5):
    L.leaves(x+rng.uniform(-.6,.6),y+rng.uniform(-.44,.53),rng.uniform(.3,1.3),1.04,430,.056,
             [(42,79,44),(51,87,58),(75,106,64),(100,124,75)])
 # Several irregular depth bands replace the evenly spaced exposed trunks.
 for i in range(28):
  x=-34+i*2.72+rng.uniform(-2,2);y=rng.uniform(27,43)
  tree(x,y,rng.uniform(10.2,19.9),rng.uniform(2.8,5.1),.32,i%2)
 for i in range(23):
  x=-20+i*2.11+rng.uniform(-1.05,1.05);y=rng.uniform(15,26)
  tree(x,y,rng.uniform(9.0,17.4),rng.uniform(2.65,4.2),.49,(i+1)%2)
 cam=PhotoCamera(j['camera'])
 # The visible poured slab is split lengthwise. Keep the modeled slab outline,
 # and use source marks for the presentation joint instead of generic crosscuts.
 for obj in sc.objects:
  if obj.name.startswith('Drive transverse expansion joints'):obj.hide_render=True
 J,K=[Vector(cam.at(uv,2,-.035))*.3048 for uv in j['photoMarks']['driveControlJoint']]
 side=(K-J).normalized().cross(Vector((0,0,1)))*.0034
 up=Vector((0,0,.0009))
 L.patch('sawn concrete joint',(128,131,126),[J-side+up,K-side+up,K+side+up,J+side+up])
 for uv,depth,r,slender in zip(j['photoMarks']['canopyTops'],(72,81,67),(3.55,4.45,2.45),(False,False,True)):
  x,y,h=(v*.3048 for v in cam.at(uv,1,depth))
  tree(x,y,h,r,.95,1,slender)
  tree(x+r*.50,y+1.9,h*.93,r*.86,.67,0,slender)
  tree(x-r*.50,y+.94,h*.88,r*.94,.64,1,slender)
 # Fill the side views with overlapping young crowns and a lower edge,
 # leaving the distinct tall stems above the right gable readable.
 for uv,depth,r in [((-14,239),60,3.65),((32,253),71,3.8),((83,282),73,3.4),
                    ((792,276),69,3.15),((840,247),74,3.62),((881,260),66,3.32),
                    ((929,237),76,3.7),((970,228),68,3.9)]:
  x,y,H=(v*.3048 for v in cam.at(uv,1,depth))
  tree(x,y,H,r,.66,0)
  L.leaves(x+r*.18,y+.7,H*.46,r*.93,2200,.101,
           [(64,95,59),(71,110,64),(93,125,68),(116,142,76),(61,96,61)])
 for i in range(38):
  x=-19+i*1.31+rng.uniform(-.6,.7);y=rng.uniform(13.2,20.8)
  L.leaves(x,y,rng.uniform(1.05,2.13),rng.uniform(1.48,2.31),900,.064,
           [(63,98,55),(79,118,69),(106,138,74),(121,144,79),(52,83,55)])
 # A continuous low woodland layer behind the foreground stems creates real
 # foliage occlusion without putting a photograph or flat green wall behind them.
 for a,b in ((-38,-9),(21,44)):
  for i in range(28):
   x=a+i*(b-a)/27+rng.uniform(-.45,.45);y=rng.uniform(22.5,29.5)
   for z,r in ((rng.uniform(1.7,3.2),1.95),(rng.uniform(3.4,5.0),1.72)):
    L.leaves(x,y,z,r*rng.uniform(.94,1.22),1900,.097,
             [(67,102,60),(95,130,77),(111,146,83),(56,89,53),(121,151,91)])
 # The photo shows a few differently sized shrubs rooted in a visible mulch bed.
 rim=[(8.61,-.06),(8.66,-.43),(9.20,-.67),(10.05,-.58),(10.91,-.64),(11.58,-.49),(11.89,-.28),(11.80,.08),(8.58,.08)]
 L.patch('mulch soil',(63,47,32),[(x,y,grade(x,y)+.022) for x,y in rim])
 for x,y,r in [(8.80,-.23,.25),(9.35,-.34,.20),(9.90,-.31,.34),(10.40,-.28,.18),(10.91,-.26,.29),(11.45,-.27,.19),(11.75,-.24,.24)]:
  for _ in range(5):
   t=rng.random()*6.28;a=rng.uniform(.25,.68)*r
   X,Y=x+a*math.cos(t),y+a*math.sin(t);z=grade(x,y)
   h=rng.uniform(.55,1.05)*r
   L.taper((x,y,z),(X,Y,z+h),r*.042,r*.008,'wood',(102,72,49))
   L.leaves(X,Y,z+h,.54*r,125,.028,[(46,78,37),(71,105,46),(99,127,57),(123,140,58)])
 for _ in range(190):
  x=rng.uniform(8.72,11.70);y=rng.uniform(-.46,-.17);z=rng.uniform(.12,.29);r=rng.uniform(.006,.011)
  if inside(x,y,rim) and rng.random()<.31:
   L.patch('small soil flower',(210,210,185),[(x-r,y,z),(x,y-r,z+.006),(x+r,y,z),(x,y+r,z+.009)])
 # Physical short turf blades near the camera, clipped against the hardscape and building.
 m=.3048
 drive=[(x*m,y*m) for x,y in j['driveway']]
 footprint=[(x*m,y*m) for x,y in j['levels'][0]['outlineFt']]
 for _ in range(53000):
  x,y=rng.uniform(-3,16.8),rng.uniform(-17.5,.9)
  if inside(x,y,drive) or inside(x,y,footprint) or inside(x,y,rim) or 6.23<x<8.63 and -1.1<y<.11:continue
  h=rng.uniform(.016,.054);blade_w=rng.uniform(.0013,.0039);d=rng.uniform(-.014,.014);z=grade(x,y)+.002
  dry=(.31+.26*math.sin(x*1.22+y*.53)*math.sin(y*.84))
  palette=[(66,101,35),(90,131,40),(122,151,55),(156,166,68)]
  if rng.random()<dry:palette=[(113,117,49),(162,146,73),(192,174,104)]
  for k in range(2):
   t=rng.random()*6.28;xx=math.cos(t)*blade_w;yy=math.sin(t)*blade_w
   L.patch('mown blade',rng.choice(palette),
           [(x-xx,y+yy,z),(x+xx,y-yy,z),(x+d,y+d,z+h)])
 L.finish_scene(sc,L.fields,rich=True)
 L.fields.clear()
 # Model the surroundings behind the listing camera as reflection context.
 # Keeping these off the direct-light rays avoids inventing foreground shadows.
 for x,y,h,r in [(3,-20.5,8.1,3.7),(12,-20.2,9.8,3.4),(20,-19.5,7.0,4.1),(25,-22.4,9.8,3.9)]:
  tree(x,y,h,r,.43,1)
 for branch in L.emit_meshes(sc,L.fields):
  branch.name='Off-camera woodland '+branch.name
  branch.visible_camera=False;branch.visible_diffuse=False;branch.visible_shadow=False
 L.fields.clear()
 world=sc.world.node_tree;n=world.nodes;l=world.links
 for material in bpy.data.materials:
  if not (material.use_nodes and material.name.startswith('leaf(')):continue
  nt=material.node_tree;bs=nt.nodes.get('Principled BSDF')
  tone=tuple(bs.inputs['Base Color'].default_value)
  tr=nt.nodes.new('ShaderNodeBsdfTranslucent')
  bs.inputs['Base Color'].default_value=tuple(min(1,v*1.43) for v in tone[:3])+(1,)
  tr.inputs[0].default_value=tuple(min(1,v*2.2) for v in tone[:3])+(1,)
  f=nt.nodes.new('ShaderNodeMixShader');f.inputs[0].default_value=.37
  nt.links.new(bs.outputs[0],f.inputs[1]);nt.links.new(tr.outputs[0],f.inputs[2])
  nt.links.new(f.outputs[0],nt.nodes.get('Material Output').inputs[0])
 env=n.new('ShaderNodeTexEnvironment');env.image=bpy.data.images.load(str(A/'daylight.hdr'),check_existing=True)
 tex=n.new('ShaderNodeTexCoord');rot=n.new('ShaderNodeVectorRotate');rot.rotation_type='Z_AXIS';rot.inputs['Angle'].default_value=.51
 l.new(tex.outputs['Generated'],rot.inputs[0]);l.new(rot.outputs[0],env.inputs[0])
 day=n.new('ShaderNodeBackground');day.inputs[1].default_value=1.13
 l.new(env.outputs[0],day.inputs[0])
 v=n.new('ShaderNodeRGBToBW');l.new(env.outputs['Color'],v.inputs[0])
 ramp=n.new('ShaderNodeMapRange');ramp.inputs['From Min'].default_value=.43;ramp.inputs['From Max'].default_value=.63
 cloudnoise=n.new('ShaderNodeTexNoise');cloudnoise.inputs['Scale'].default_value=7.8
 cloudnoise.inputs['Detail'].default_value=4.2
 cloudstretch=n.new('ShaderNodeVectorMath');cloudstretch.operation='MULTIPLY'
 cloudstretch.inputs[1].default_value=(1.5,1.4,2.3)
 l.new(tex.outputs['Generated'],cloudstretch.inputs[0]);l.new(cloudstretch.outputs[0],cloudnoise.inputs[0])
 cloudfield=n.new('ShaderNodeMix');cloudfield.data_type='FLOAT';cloudfield.inputs[0].default_value=.46
 l.new(v.outputs[0],cloudfield.inputs[2]);l.new(cloudnoise.outputs['Fac'],cloudfield.inputs[3])
 l.new(cloudfield.outputs[0],ramp.inputs[0])
 # Register broad cloud-bank locations without projecting any listing pixels.
 # A textured directional envelope leaves irregular silhouettes and sky gaps.
 cloud_cover=ramp.outputs[0]
 warp=n.new('ShaderNodeTexNoise');warp.inputs['Scale'].default_value=8.8
 warp.inputs['Detail'].default_value=4.4;warp.inputs['Roughness'].default_value=.63
 l.new(tex.outputs['Generated'],warp.inputs[0])
 centered=n.new('ShaderNodeVectorMath');centered.operation='SUBTRACT';centered.inputs[1].default_value=(.5,.5,.5)
 l.new(warp.outputs['Color'],centered.inputs[0])
 amount=n.new('ShaderNodeVectorMath');amount.operation='SCALE';amount.inputs['Scale'].default_value=.48
 l.new(centered.outputs[0],amount.inputs[0])
 warp_add=n.new('ShaderNodeVectorMath');warp_add.operation='ADD'
 l.new(tex.outputs['Generated'],warp_add.inputs[0]);l.new(amount.outputs[0],warp_add.inputs[1])
 normal=n.new('ShaderNodeVectorMath');normal.operation='NORMALIZE';l.new(warp_add.outputs[0],normal.inputs[0])
 for uv,radius,strength in [((4,62),.218,.76),((95,61),.159,.66),((668,34),.154,.64),((746,90),.119,.55)]:
  axis=Vector(cam.at(uv,1,0))-Vector(cam.location)
  dot=n.new('ShaderNodeVectorMath');dot.operation='DOT_PRODUCT';dot.inputs[1].default_value=axis.normalized()
  l.new(normal.outputs[0],dot.inputs[0])
  ab=n.new('ShaderNodeMath');ab.operation='ABSOLUTE';l.new(dot.outputs['Value'],ab.inputs[0])
  edge=n.new('ShaderNodeMapRange');edge.interpolation_type='SMOOTHERSTEP'
  edge.inputs['From Min'].default_value=math.cos(radius);edge.inputs['From Max'].default_value=math.cos(radius*.75)
  l.new(ab.outputs[0],edge.inputs[0])
  soft=n.new('ShaderNodeMath');soft.operation='MULTIPLY_ADD';soft.inputs[1].default_value=1.22
  soft.inputs[2].default_value=strength-.52;l.new(cloudnoise.outputs['Fac'],soft.inputs[0])
  amt=n.new('ShaderNodeMath');amt.operation='MULTIPLY';l.new(edge.outputs[0],amt.inputs[0]);l.new(soft.outputs[0],amt.inputs[1])
  total=n.new('ShaderNodeMath');total.operation='MAXIMUM'
  l.new(cloud_cover,total.inputs[0]);l.new(amt.outputs[0],total.inputs[1]);cloud_cover=total.outputs[0]
 mix=n.new('ShaderNodeMixRGB');mix.inputs[1].default_value=(.091,.234,.73,1);mix.inputs[2].default_value=(.94,1.01,1.09,1)
 l.new(cloud_cover,mix.inputs[0])
 seen=n.new('ShaderNodeBackground');seen.inputs[1].default_value=1.05;l.new(mix.outputs[0],seen.inputs[0])
 ray=n.new('ShaderNodeLightPath');f=n.new('ShaderNodeMixShader')
 l.new(ray.outputs['Is Camera Ray'],f.inputs[0]);l.new(day.outputs[0],f.inputs[1]);l.new(seen.outputs[0],f.inputs[2])
 l.new(f.outputs[0],n.get('World Output').inputs['Surface'])
 for material in bpy.data.materials:
  if not (material.use_nodes and material.name.startswith('grass(')):continue
  nt=material.node_tree;bs=nt.nodes.get('Principled BSDF');co=nt.nodes.new('ShaderNodeTexCoord')
  scale=nt.nodes.new('ShaderNodeVectorMath');scale.operation='SCALE';scale.inputs['Scale'].default_value=.57
  nt.links.new(co.outputs['Object'],scale.inputs[0])
  t=nt.nodes.new('ShaderNodeTexImage');t.image=bpy.data.images.load(str(A/'mown-grass.jpg'),check_existing=True)
  nt.links.new(scale.outputs[0],t.inputs['Vector'])
  lum=nt.nodes.new('ShaderNodeRGBToBW');nt.links.new(t.outputs[0],lum.inputs[0])
  blades=nt.nodes.new('ShaderNodeValToRGB')
  blades.color_ramp.elements[0].position=.18;blades.color_ramp.elements[0].color=(.003,.014,.0005,1)
  blades.color_ramp.elements[1].position=.51;blades.color_ramp.elements[1].color=(.071,.164,.005,1)
  blades.color_ramp.elements.new(.34).color=(.014,.060,.0017,1)
  nt.links.new(lum.outputs[0],blades.inputs[0])
  relief=nt.nodes.new('ShaderNodeBump');relief.inputs['Strength'].default_value=.52;relief.inputs['Distance'].default_value=.0032
  nt.links.new(lum.outputs[0],relief.inputs['Height']);nt.links.new(relief.outputs[0],bs.inputs['Normal'])
  grain=nt.nodes.new('ShaderNodeTexNoise');grain.inputs['Scale'].default_value=1.24;grain.inputs['Detail'].default_value=3.4
  nt.links.new(co.outputs['Object'],grain.inputs['Vector'])
  ra=nt.nodes.new('ShaderNodeValToRGB')
  ra.color_ramp.elements[0].position=.29
  ra.color_ramp.elements[0].color=(.34,.57,.20,1);ra.color_ramp.elements[1].position=.74
  ra.color_ramp.elements[1].color=(2.22,1.48,1.02,1)
  ra.color_ramp.elements.new(.52).color=(.84,1.02,.70,1)
  nt.links.new(grain.outputs['Fac'],ra.inputs[0])
  turf=nt.nodes.new('ShaderNodeMixRGB');turf.blend_type='MULTIPLY';turf.inputs[0].default_value=.93
  nt.links.new(blades.outputs[0],turf.inputs[1]);nt.links.new(ra.outputs[0],turf.inputs[2])
  patches=nt.nodes.new('ShaderNodeTexNoise');patches.inputs['Scale'].default_value=3.9
  patches.inputs['Roughness'].default_value=.69;patches.inputs['Detail'].default_value=4
  nt.links.new(co.outputs['Object'],patches.inputs['Vector'])
  drought=nt.nodes.new('ShaderNodeValToRGB')
  drought.color_ramp.elements[0].position=.32;drought.color_ramp.elements[0].color=(.43,.57,.36,1)
  drought.color_ramp.elements[1].position=.74;drought.color_ramp.elements[1].color=(.48,.36,.105,1)
  drought.color_ramp.elements.new(.54).color=(.96,1.01,.73,1)
  drought.color_ramp.elements.new(.70).color=(1.99,1.29,.64,1)
  nt.links.new(patches.outputs['Fac'],drought.inputs[0])
  tone=nt.nodes.new('ShaderNodeMixRGB');tone.blend_type='MULTIPLY';tone.inputs[0].default_value=.80
  nt.links.new(turf.outputs[0],tone.inputs[1]);nt.links.new(drought.outputs[0],tone.inputs[2]);nt.links.new(tone.outputs[0],bs.inputs['Base Color'])
 sdata=bpy.data.lights.new('Daylight','SUN');sdata.energy=3.85;sdata.angle=.019;sdata.color=(1,.979,.921)
 sun=bpy.data.objects.new('Daylight',sdata);sc.collection.objects.link(sun)
 sun.rotation_euler=Vector(fall_direction(cam,j['photoMarks']['eastLawnShadow'])).to_track_quat('-Z','Y').to_euler()
 # A broad front bounce keeps sunlit board faces neutral while giving real
 # directional contact shadows under the porch, junipers and garage trim.
 panel=bpy.data.lights.new('Diffuse sky over driveway','AREA')
 panel.energy=1240;panel.shape='DISK';panel.size=16;panel.color=(.88,.95,1)
 light=bpy.data.objects.new(panel.name,panel);sc.collection.objects.link(light)
 light.location=(3.8,-11.8,10.2)
 light.rotation_euler=Vector((.1,.67,-.64)).to_track_quat('-Z','Y').to_euler()
 # Local upward bounce approximates pale concrete reflected into the rakes.
 # Link just the trim so the façade and calibrated lawn shadow stay unchanged.
 receivers=bpy.data.collections.new('Roof trim bounce receivers')
 sc.collection.children.link(receivers)
 for ob in tuple(sc.objects):
  if any(t in ob.name for t in (' soffit',' fascia')):
   receivers.objects.link(ob)
 under=bpy.data.lights.new('Drive and lawn bounce under rakes','AREA')
 under.energy=540;under.shape='DISK';under.size=10;under.color=(1.0,.944,.829)
 up=bpy.data.objects.new(under.name,under);sc.collection.objects.link(up)
 up.location=(6.0,-6.4,.12)
 up.rotation_euler=Vector((.06,.68,1.0)).to_track_quat('-Z','Y').to_euler()
 up.light_linking.receiver_collection=receivers
 # Soft sky bounce beyond the right edge gives the woodland interior depth
 # without lifting the whole façade or erasing the hard ground shadow.
 forest_sky=bpy.data.lights.new('East clearing skylight','SPOT')
 forest_sky.energy=5300;forest_sky.spot_size=.94;forest_sky.spot_blend=.89
 forest_sky.shadow_soft_size=4.5;forest_sky.color=(.94,.98,1)
 bounce=bpy.data.objects.new(forest_sky.name,forest_sky);sc.collection.objects.link(bounce)
 bounce.location=(22,5.5,18.5)
 bounce.rotation_euler=Vector((.33,.85,-.55)).to_track_quat('-Z','Y').to_euler()
 c=j['camera'];yaw,pitch=c['yawRad'],c['pitchRad'];W,H=c['referenceSizePixels'];x,y=c['principalPixels']
 cd=bpy.data.cameras.new('Original fitted listing camera');co=bpy.data.objects.new(cd.name,cd);sc.collection.objects.link(co)
 cd.lens=cd.sensor_width*c['focalPixels']/W;cd.shift_x=(W/2-x)/W;cd.shift_y=(y-H/2)/W;cd.clip_end=228
 co.location=Vector(c['locationFt'])*.3048
 co.rotation_euler=Vector((math.cos(yaw)*math.cos(pitch),math.sin(yaw)*math.cos(pitch),math.sin(pitch))).to_track_quat('-Z','Y').to_euler()
 sc.camera=co;sc.render.engine='CYCLES';sc.cycles.samples=s;sc.cycles.use_denoising=False;sc.cycles.adaptive_threshold=.022;sc.cycles.max_bounces=5
 sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast';sc.view_settings.exposure=.48
 sc.render.resolution_x=w;sc.render.resolution_y=round(w*H/W);sc.render.resolution_percentage=100
 sc.render.image_settings.file_format='JPEG';sc.render.image_settings.quality=96
 sc.render.filepath=str(out)
 bpy.ops.render.render(write_still=True)
 # Second real render from an eye-height sidewalk viewpoint, same model and materials.
 co.location=Vector((16.4,-39.5,5.55))*.3048
 co.rotation_euler=(Vector((19.2,1.9,11.05))*.3048-co.location).to_track_quat('-Z','Y').to_euler()
 cd.lens=27.5;cd.shift_x=0;cd.shift_y=0
 sc.cycles.samples=min(s,35)
 sc.render.resolution_x=min(w,960);sc.render.resolution_y=round(min(w,960)*.75)
 sc.render.filepath=str(out.with_name('Gladeview-eye-height.jpg'))
 bpy.ops.render.render(write_still=True)
