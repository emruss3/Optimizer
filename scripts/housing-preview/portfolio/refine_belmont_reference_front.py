"""Resolve Belmont's recessed terrace materials in its actual placement model.

blender -b -t 2 --python-exit-code 1 --python refine_belmont_reference_front.py -- PLACEMENT_DIR
The reference informs the finish and lighting only. Openings, plan and drive stay original.
"""
from pathlib import Path
import math
import sys

import bpy

FT=.3048
ROOT=Path(sys.argv[sys.argv.index('--')+1])


def material(name):
    m=bpy.data.materials.get(name)
    if not m:m=bpy.data.materials.new(name)
    m.use_nodes=True
    return m,m.node_tree.nodes.get('Principled BSDF')


def finish(name,rgb,rough,metal=0):
    m,p=material(name)
    for old in list(p.inputs['Base Color'].links):m.node_tree.links.remove(old)
    p.inputs['Base Color'].default_value=(*rgb,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    return m,p


def texture(m, name, width, height, evaluate, socket):
    im=bpy.data.images.new(name,width,height,alpha=True)
    im.colorspace_settings.name='Linear Rec.709'
    im.pixels.foreach_set([p for y in range(height) for x in range(width)
                          for p in (*evaluate(x/(width-1),y/(height-1)),1)])
    im.pack()
    n=m.node_tree.nodes.new('ShaderNodeTexImage');n.image=im
    n.extension='EXTEND'
    p=m.node_tree.nodes.get('Principled BSDF')
    m.node_tree.links.new(n.outputs['Color'],p.inputs[socket])


def mesh_uv(obj, axes, ranges):
    uv=obj.data.uv_layers.active or obj.data.uv_layers.new(name='Baked finish UV')
    for p in obj.data.polygons:
        for li in p.loop_indices:
            co=obj.matrix_world@obj.data.vertices[obj.data.loops[li].vertex_index].co/FT
            uv.data[li].uv=tuple((co[axis]-lo)/(hi-lo) for axis,(lo,hi) in zip(axes,ranges))


def box(name,bounds,mat):
    x,y,z,X,Y,Z=bounds
    vs=[tuple(v*FT for v in point) for h in (z,Z)
        for point in ((x,y,h),(X,y,h),(X,Y,h),(x,Y,h))]
    ds=bpy.data.meshes.new(name)
    ds.from_pydata(vs,[],[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
    ds.materials.append(mat);ds.update()
    obj=bpy.data.objects.new(name,ds);bpy.context.collection.objects.link(obj)
    return obj


def room_tone(i,u,v):
    # One bright ceiling fixture per sash plus irregular warm interior colors,
    # not a flat orange window or a pasted image. The darker bottom is flooring.
    spot=math.exp(-((u-.5)/.31)**2-((v-.87)/.12)**2)
    core=math.exp(-((u-.5)/.06)**2-((v-.91)/.015)**2)
    reveal=max(0,1-(min(u,1-u)*10))*.3
    furnishing=.055*math.exp(-((u-(.69 if i==0 else .25))/.13)**4-((v-.23)/.17)**6)
    value=.31+.27*spot+.37*core-.17*max(0,1-v*3)-reveal-furnishing
    return max(.12,value)*.9,max(.10,value)*.57,max(.055,value)*.27


def emitted(m,p,name,w,h,f,strength):
    texture(m,name,w,h,f,'Emission Color')
    p.inputs['Emission Strength'].default_value=strength


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(ROOT/'gh02-v4.glb'))
bpy.context.view_layer.update()

# Neutral gray cast-panel coloring replaces yellow-gray on the frame. Subtle
# concrete clouding stays continuous across the real panel divisions.
for name,rgb in [('Belmont pale greige architectural cement panel',(.49,.509,.511)),
                 ('fiber cement',(.385,.408,.418)),('lower cement',(.415,.441,.45))]:
    cement,p=finish(name,rgb,.84)
    cement.name=name.replace('pale greige architectural cement panel','cool gray exposed architectural concrete')
    texture(cement,cement.name+' mineral mottling',96,64,
      lambda u,v:tuple(c*(1+.034*math.sin(u*51+v*18)*math.cos(v*59)+.024*math.cos(u*183-v*95)) for c in rgb),
      'Base Color')
# Preserve the project-original garage and both groundsill positions.
finish('doorgray',(.14,.148,.146),.76,.18)
finish('pier',(.24,.248,.245),.89)
finish('Belmont blue charcoal box soffit and shadow lines',(.079,.087,.089),.78)
finish('Belmont charcoal anodized door metal',(.036,.032,.029),.53,.34)
finish('bronze',(.047,.043,.039),.52,.32)
finish('charcoal',(.205,.177,.143),.88)
finish('Belmont golden thermally finished wood',(.34,.162,.054),.71)

# The existing ceiling is genuinely framed with modeled longitudinal boards.
# Bake tiny lengthwise timber checks and a restrained row of downlight spill.
ceil,p=finish('soffit',(.28,.125,.036),.71)
ceil.name='Belmont longitudinal honey timber above terrace'
ceiling=bpy.data.objects['Longitudinal warm timber soffit board']
mesh_uv(ceiling,(0,1),((1.73,27.55),(.2,8.28)))
def ceiling_color(u,v):
    grain=.10*math.sin(1147*u+.5*math.sin(24*v))+.055*math.sin(385*u-2*v)+.03*math.sin(461*u+23*v)
    return (.323*(1+grain),.151*(1+grain),.053*(1+grain))
texture(ceil,'Belmont linear cedar figure',256,96,ceiling_color,'Base Color')
def ceiling_glow(u,v):
    x=1.73+25.82*u;y=.2+8.08*v
    g=sum(math.exp(-((x-c)/1.52)**2-((y-3.43)/1.37)**2) for c in (4.9,11.1,17.2,23.8))
    return .15*g,.062*g,.016*g
emitted(ceil,p,'Belmont four soffit fixture pools',256,80,ceiling_glow,.88)

# Each unchanged front opening has real clear glass, a mullion in front and two
# lit room returns behind. Alpha blend is part of the GLB, not scene UI state.
glass,p=finish('Belmont terrace clear glazing with shallow sky tint',(.57,.545,.499),.17)
glass.name='Belmont terrace thin clear room-view glazing'
p.inputs['Alpha'].default_value=.18
glass.surface_render_method='BLENDED'
glass.use_backface_culling=True
for i,(l,r) in enumerate(((6.08,11.92),(17.10,22.94))):
    room,p=finish('Belmont warm visible room return '+str(i+1),(.55,.355,.147),.84)
    emitted(room,p,'Belmont luminous interior '+str(i+1),128,128,
            lambda u,v:room_tone(i,u,v),1.64)
    o=box('Belmont luminous twin room return '+str(i+1),(l-.40,9.08,12.84,r+.40,9.15,19.20),room)
    mesh_uv(o,(0,2),((l,r),(12.9,19.14)))
    # Real narrow room-side jambs inside each existing apartment aperture.
    liner=bpy.data.materials['Belmont charcoal anodized door metal']
    for x in (l+.07,r-.07):
        box('Belmont door side reveal '+str(i+1),(x-.022,8.46,12.88,x+.022,8.88,19.08),liner)

# A continuous thin panel under the cantilever reflects its own five cans.
# Baked photometric falloff travels with the home in the studio and live glTF.
# The panel sits above the vehicle aperture and does not slide either door.
header,p=finish('Belmont concrete header with warm downlight wash',(.415,.441,.45),.84)
x0,x1,z0,z1=5.51,23.88,8.875,11.69
def header_glow(u,v):
    x=x0+(x1-x0)*u
    spread=.40+.75*(1-v)
    g=sum(math.exp(-((x-c)/spread)**2)*math.exp(-(1-v)*1.95) for c in (6.8,10.5,14.6,18.9,22.8))
    edge=min(1,u*18,(1-u)*18,v*13)
    return .87*g*edge,.51*g*edge,.168*g*edge
emitted(header,p,'Belmont five fixed garage fixture wall washes',400,96,header_glow,1.00)
o=box('Belmont cantilever light-washed concrete header',(x0,1.472,z0,x1,1.495,z1),header)
mesh_uv(o,(0,2),((x0,x1),(z0,z1)))

bpy.context.view_layer.update()
coords=[o.matrix_world@v.co/FT for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
print('BELMONT V5 BOUNDS FT',[[round(f(c[i] for c in coords),4) for i in range(3)] for f in (min,max)])
bpy.ops.export_scene.gltf(filepath=str(ROOT/'gh02-v5.glb'),export_format='GLB',
                         export_texcoords=True,export_normals=True)
