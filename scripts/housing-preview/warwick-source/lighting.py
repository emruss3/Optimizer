"""Procedural materials and illustrative site lighting for portfolio exteriors."""
import bpy, sys, os, json, math, random, bmesh
from collections import defaultdict
from mathutils import Vector
from math import sin,cos,pi
def srgb(rgb):
 return tuple((v/255/12.92 if v/255<=.04045 else ((v/255+.055)/1.055)**2.4) for v in rgb[:3])+(1,)
def color(r,g,b): return srgb((r,g,b))
def mat(s,rgb):
 key=(s,*rgb[:3])
 if key in fx:return fx[key]
 m=bpy.data.materials.new(s+str(rgb[:3])); m.use_nodes=True; fx[key]=m
 n=m.node_tree.nodes; L=m.node_tree.links
 bs=n.get('Principled BSDF'); c=srgb(rgb); bs.inputs['Base Color'].default_value=c; bs.inputs['Roughness'].default_value=.79
 if s=='glass':
  bs.inputs['Base Color'].default_value=(.93,.96,.98,1); bs.inputs['Transmission Weight'].default_value=1.; bs.inputs['IOR'].default_value=1.46; bs.inputs['Roughness'].default_value=.07
 elif s in ('residential-seam','metalwork'): bs.inputs['Metallic'].default_value=.27; bs.inputs['Roughness'].default_value=.51
 elif any(q in s for q in ('brick','concrete','ashlar','shingle','grass','asphalt','soil','wood','batten','lap')):
  t=n.new('ShaderNodeTexCoord'); tex=n.new('ShaderNodeTexNoise')
  scale=1.9 if s in ('grass','asphalt') else 6.
  tex.inputs['Scale'].default_value=scale; tex.inputs['Detail'].default_value=4; L.new(t.outputs['Object'],tex.inputs['Vector'])
  ramp=n.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position=.18;ramp.color_ramp.elements[1].position=.85
  ramp.color_ramp.elements[0].color=tuple(v*.64 for v in c[:3])+(1,); ramp.color_ramp.elements[1].color=tuple(min(1,v*1.22+.005) for v in c[:3])+(1,)
  L.new(tex.outputs['Fac'],ramp.inputs['Fac']); L.new(ramp.outputs[0],bs.inputs['Base Color'])
  bump=n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value=.45; bump.inputs['Distance'].default_value=.012 if s=='grass' else .005
  grain=n.new('ShaderNodeTexNoise'); grain.inputs['Scale'].default_value=145; L.new(t.outputs['Object'],grain.inputs['Vector'])
  L.new(grain.outputs['Fac'],bump.inputs['Height']); L.new(bump.outputs['Normal'],bs.inputs['Normal'])
  if s=='residential-brick':
   split=n.new('ShaderNodeSeparateXYZ'); L.new(t.outputs['Object'],split.inputs[0])
   plus=n.new('ShaderNodeMath'); plus.operation='ADD'; L.new(split.outputs[0],plus.inputs[0]); L.new(split.outputs[1],plus.inputs[1])
   co=n.new('ShaderNodeCombineXYZ'); L.new(plus.outputs[0],co.inputs[0]); L.new(split.outputs[2],co.inputs[1])
   tile=n.new('ShaderNodeTexBrick');tile.inputs['Scale'].default_value=1.;tile.inputs['Brick Width'].default_value=.205;tile.inputs['Row Height'].default_value=.069
   tile.inputs['Mortar Size'].default_value=.004;tile.inputs['Mortar Smooth'].default_value=.0008
   tile.inputs['Mortar'].default_value=color(143,128,111); tile.inputs['Color2'].default_value=tuple(v*.71 for v in c[:3])+(1,)
   L.new(co.outputs[0],tile.inputs['Vector']);L.new(ramp.outputs[0],tile.inputs['Color1']);L.new(tile.outputs['Color'],bs.inputs['Base Color'])
   b2=n.new('ShaderNodeBump');b2.invert=True;b2.inputs['Strength'].default_value=.78;b2.inputs['Distance'].default_value=.013
   L.new(tile.outputs['Fac'],b2.inputs['Height']);L.new(bump.outputs['Normal'],b2.inputs['Normal']);L.new(b2.outputs['Normal'],bs.inputs['Normal'])
 return m
def clean(a):
 b=[tuple(q) for q in a]
 return b[:-1] if b[0]==b[-1] else b
def add(s,c,vs,fs):
 M=mat(s,c); V,Q=fields[M]; i=len(V);V.extend(vs);Q.extend(tuple(t+i for t in f) for f in fs)
def slab(s,c,a,d):
 a=clean(a); N=len(a)
 if N<3:return
 add(s,c,a+[(x,y,z+d) for x,y,z in a],[tuple(range(N-1,-1,-1)),tuple(range(N,N*2))]+[(i,(i+1)%N,(i+1)%N+N,i+N) for i in range(N)])
def patch(s,c,a):
 a=clean(a)
 if len(a)>2:add(s,c,a,[tuple(range(len(a)))])
def pad(s,c,x,y,w,d,z=.003,z2=None,thick=.055):
 if z2==None:z2=z
 slab(s,c,[(x,y,z-thick),(x+w,y,z-thick),(x+w,y+d,z2-thick),(x,y+d,z2-thick)],thick)
def leaves(x,y,z,r,count,l,palette=None):
 # Curved blades with a softly folded midrib. Tilt and hue vary per leaf,
 # avoiding the billboard look of identical flat, dark diamonds.
 palette=palette or [(65,90,44),(77,105,49),(111,136,61),(95,119,47),(76,103,39),(118,142,62),(56,77,41)]
 for j in range(int(count*.74)):
  a=rng.random()*2*pi;u=rng.uniform(-1,1);t=r*rng.random()**.40
  v=math.sqrt(1-u*u)*t; A=x+v*cos(a);B=y+v*sin(a);Z=z+t*u*.83
  q=rng.random()*2*pi;l0=l*rng.uniform(.57,1.48);dx=l0*cos(q);dy=l0*sin(q)
  fold=rng.uniform(.045,.43)*l0; tilt=rng.uniform(-.66,.61)*l0;width=rng.uniform(.27,.53)
  V=[(A-dx,B-dy,Z-tilt),(A-dx*.42-dy*width*.74,B-dy*.42+dx*width*.74,Z-tilt*.42),
     (A+dx*.3-dy*width,B+dy*.3+dx*width,Z+tilt*.3),
     (A+dx,B+dy,Z+tilt+fold*.3),
     (A+dx*.39+dy*width,B+dy*.39-dx*width,Z+tilt*.39-fold*.31),
     (A-dx*.4+dy*width*.73,B-dy*.4-dx*width*.73,Z-tilt*.4-fold*.20),
     (A,B,Z+fold)]
  tone=rng.choice(palette)
  add('leaf',tone,V,[(0,1,2,6),(2,3,6),(3,4,5,6),(5,0,6)])
def taper(a,b,r0,r1,material='wood',tone=(91,76,61)):
 a=Vector(a);b=Vector(b);d=b-a;u=d.normalized().cross(Vector((0,1,0))).normalized()*1.0; v=d.normalized().cross(u)
 rings=[tuple(q+r*(cos(i*pi/4)*u+sin(i*pi/4)*v)) for q,r in [(a,r0),(b,r1)] for i in range(8)]
 add(material,tone,rings,[(i,(i+1)%8,(i+1)%8+8,i+8) for i in range(8)])
def emit_meshes(sc,fields):
 objects=[]
 for material,(v,f) in fields.items():
  m=bpy.data.meshes.new(material.name); m.from_pydata(v,[],f); m.update()
  ob=bpy.data.objects.new(material.name,m); sc.collection.objects.link(ob); ob.data.materials.append(material)
  objects.append(ob)
 return objects
def finish_scene(sc,fields,rich=False):
 emit_meshes(sc,fields)
 world=bpy.data.worlds.new('Daylight');world.use_nodes=True;sc.world=world; n=world.node_tree.nodes;L=world.node_tree.links
 sky=n.new('ShaderNodeTexSky');sky.sky_type='NISHITA';sky.sun_disc=False;sky.sun_elevation=.59;sky.sun_rotation=4.0;sky.dust_density=.45
 b=n.get('Background');L.new(sky.outputs[0],b.inputs[0]); b.inputs[1].default_value=.44 if rich else .46
 b2=n.new('ShaderNodeBackground'); b2.inputs[1].default_value=.96 if rich else .88
 t=n.new('ShaderNodeTexCoord'); co=n.new('ShaderNodeVectorMath'); co.operation='MULTIPLY'; co.inputs[1].default_value=(2.7,3.1,8.3); L.new(t.outputs['Normal'],co.inputs[0])
 cl=n.new('ShaderNodeTexNoise'); cl.inputs['Scale'].default_value=3.22; cl.inputs['Detail'].default_value=4.5; L.new(co.outputs[0],cl.inputs['Vector'])
 ramp=n.new('ShaderNodeValToRGB');ramp.color_ramp.elements[0].position=.57 if rich else .49;ramp.color_ramp.elements[0].color=color(76,144,207) if rich else color(134,177,213)
 ramp.color_ramp.elements[1].position=.73;ramp.color_ramp.elements[1].color=(.98,1.04,1.08,1)
 L.new(cl.outputs['Fac'],ramp.inputs[0]);L.new(ramp.outputs[0],b2.inputs[0])
 mix=n.new('ShaderNodeMixShader');ray=n.new('ShaderNodeLightPath');L.new(ray.outputs['Is Camera Ray'],mix.inputs[0]);L.new(b.outputs[0],mix.inputs[1]);L.new(b2.outputs[0],mix.inputs[2]);L.new(mix.outputs[0],n.get('World Output').inputs[0])
