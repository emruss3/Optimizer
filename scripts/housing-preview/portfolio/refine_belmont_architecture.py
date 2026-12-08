"""Belmont candidate: a continuous pale surround, a recessed flat sectional door,
and separately modeled lighting and room depth. This does not move either threshold.

blender -b --python-exit-code 1 --python refine_belmont_architecture.py -- SOURCE.glb OUTPUT.glb
"""
import math
import sys
import bpy
from mathutils import Vector

src, out = sys.argv[sys.argv.index("--")+1:]
ft = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
scene = bpy.context.scene

def matte(name, rgb, rough=.76, metal=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*rgb, 1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    return m, p

def box(label, dims, material, bevel=0):
    a = Vector(dims[:3])
    b = Vector(dims[3:])
    bpy.ops.mesh.primitive_cube_add(size=1, location=(a+b)*(.5*ft))
    o = bpy.context.object
    o.name = label
    o.dimensions = (b-a)*ft
    o.data.materials.append(material)
    if bevel:
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        m = o.modifiers.new('Formwork soft edge', 'BEVEL')
        m.width = bevel*ft
        m.segments = 2
    return o

def emit_wash(o, material, bsdf, bounds, centers):
    l,d,r,t = bounds
    w,h = 320,128
    image = bpy.data.images.new('Belmont overlapping warm cone wash',width=w,height=h)
    pixels = []
    for i in range(h):
        z = d+(t-d)*i/(h-1)
        v = (z-d)/(t-d)
        for j in range(w):
            x = l+(r-l)*j/(w-1)
            cone_width = .33+.85*(1-v)
            g = sum(math.exp(-((x-c)/cone_width)**2) for c in centers)
            g *= .58 * math.exp(-2.5*(1-v))
            pixels.extend((g, .66*g, .26*g, 1))
    image.pixels.foreach_set(pixels)
    image.pack()
    n = material.node_tree.nodes.new('ShaderNodeTexImage')
    n.image = image
    material.node_tree.links.new(n.outputs['Color'],bsdf.inputs['Emission Color'])
    bsdf.inputs['Emission Strength'].default_value = .84
    uv = o.data.uv_layers.active
    bpy.context.view_layer.update()
    for i, v in enumerate(o.data.loops):
        p = o.matrix_world@o.data.vertices[v.vertex_index].co/ft
        uv.data[i].uv = ((p.x-l)/(r-l),(p.z-d)/(t-d))

bpy.data.objects.remove(bpy.data.objects['Belmont cantilever light-washed concrete header'], do_unlink=True)
thresholds = bpy.data.objects['Recessed garage door']
# Keep the original bulk door, Garage-depth wall opening, and access threshold.
# Cover the chunky horizontal raised rails with a lightly jointed flat-faced door.
skin, _ = matte('Belmont satin charcoal flush sectional',(.095,.105,.105),.59,.19)
joint, _ = matte('Belmont folded jamb and sectional seals',(.025,.027,.028),.69,.12)
for i in range(4):
    lo=.55+i*1.98
    box('Flush sectional leaf with recessed joint', (5.64,1.59,lo,23.56,1.75,lo+1.954), skin,.018)
for x in (5.50,23.56):
    box('Deep dark garage jamb seal', (x,1.46,.53,x+.083,1.64,8.55), joint,.009)
box('Recessed garage head seal',(5.51,1.47,8.45,23.64,1.67,8.60),joint,.01)

cement,_ = matte('Belmont warm mineral cast surround',(.52,.526,.507),.79)
reveal,_ = matte('Belmont fine concrete reveal',(.206,.214,.204),.85)
wood,_ = matte('Belmont amber cedar lower soffit',(.32,.16,.059),.66)
wash,p = matte('Belmont softly washed concrete head',(.52,.526,.507),.79)
# Actual horizontal slab edge reads as concrete rather than a dark applied bar.
box('Continuous pale balcony slab nosing', (.05,-.20,11.82,29.12,.27,12.31),cement,.042)
box('Thin shadow joint beneath balcony nosing', (.08,-.205,11.76,29.08,-.19,11.82),reveal,.008)
# The lower surround returns to the sectional without masking the separate entry.
o = box('Depth modeled cast garage lintel',(5.34,1.225,8.59,23.82,1.49,11.78),wash,.027)
emit_wash(o,wash,p,(5.34,8.59,23.82,11.78),(6.73,10.52,14.32,18.16,21.95))
box('Cedar cantilever return with actual fixture pockets',(5.36,.15,11.62,23.83,1.27,11.76),wood,.018)
for x in (5.34,23.82):
    a,b = ((5.16,5.35) if x < 10 else (23.81,24.00))
    box('Full height garage surround return',(a,1.23,.46,b,1.52,11.79),cement,.021)
for x in (6.73,10.52,14.32,18.16,21.95):
    bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=.12*ft,depth=.052*ft,location=(x*ft,.85*ft,11.61*ft))
    bpy.context.object.name='Recessed lower downlight trim ring'
    bpy.context.object.data.materials.append(joint)
    disk, bsdf=matte('Belmont warm lamp diffuser',(.78,.60,.32),.55)
    bsdf.inputs['Emission Color'].default_value=(1.,.58,.243,1)
    bsdf.inputs['Emission Strength'].default_value=2.3
    bpy.ops.mesh.primitive_cylinder_add(vertices=24,radius=.087*ft,depth=.013*ft,location=(x*ft,.85*ft,11.578*ft))
    bpy.context.object.name='Downward luminous diffusion disk'
    bpy.context.object.data.materials.append(disk)

# Raise the two upper door heads by 2.14 ft while holding the sill,
# floor area, and back wall footprint fixed. Lift adjacent head vertices in
# the actual wall and frame, avoiding a bright false opening over solid wall.
bpy.context.view_layer.update()
full_prefix = ('Upper framed glazing aperture glass','Belmont charcoal anodized door metal',
               'Belmont luminous twin room return','Belmont door side reveal')
for obj in list(scene.objects):
    if obj.type != 'MESH':
        continue
    full = obj.name.startswith(full_prefix)
    opening_wall = obj.name in ('Recessed dark back wall','Dark balcony guard vertical')
    if not (full or opening_wall):
        continue
    inv = obj.matrix_world.inverted()
    for vert in obj.data.vertices:
        co = obj.matrix_world @ vert.co / ft
        if full:
            lift = 2.14*min(1,max(0,(co.z-12.86)/6.20))
        elif 8.12 < co.y < 9.2 and 18.7 < co.z < 19.5:
            lift = 2.14
        else:
            lift = 0
        if lift:
            co.z += lift
            vert.co = inv @ (co*ft)
    obj.data.update()

bpy.context.view_layer.update()
assert thresholds.name == 'Recessed garage door'
for label,x,z in [('independent entry',2.,4.5),('sectional center',14.6,4.),('upper glazing',8.4,20.7)]:
    hit,p,_,_,ob,_=scene.ray_cast(bpy.context.evaluated_depsgraph_get(),Vector((x,-25,z))*ft,Vector((0,1,0)))
    assert hit, label
    if label == 'upper glazing':
        assert ob.name == 'Upper framed glazing aperture glass', ob.name
    print(label,ob.name,round(p.y/ft,3))
bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',export_texcoords=True,export_normals=True,export_extras=True)
