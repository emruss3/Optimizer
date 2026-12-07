"""Belmont placement revision 2: keep the street front; open the rear to the living spaces.

blender -b --python-exit-code 1 --python rebuild_belmont.py -- PLACEMENT_DIR
"""
import pathlib
import sys

import bpy
from mathutils import Vector

FT = .3048
root = pathlib.Path(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'gh02-v1.glb'))
scene = bpy.context.scene
bpy.context.view_layer.update()

shell = [ob for ob in scene.objects if ob.type == 'MESH'
    and any(ob.name.startswith(n) for n in (
    'Garage left wall', 'Garage sectional reveal edge', 'Cantilever slab',
))]
# Rear wall is a rainscreen over a deeper shell. The cut spans both layers,
# leaving the street openings, terrace and garage untouched.
cuts = [
    ('Lower gallery garden glazing', 6.4, 12.3, 3.04, 8.06),
    ('Lower guest bedroom window', 21.1, 26.6, 3.24, 8.12),
    ('Stair landing rear glazing', 4.4, 8.5, 15.66, 20.58),
    ('Primary bedroom rear window', 20.8, 26.2, 15.76, 20.68),
]

def material(name, rgb, roughness):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    return m

def box(name, bounds, mat=None):
    x,y,z,X,Y,Z = bounds
    vertices = [(a*FT,b*FT,c*FT) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))]
    faces = [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    ob = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(ob)
    if mat is not None:
        mesh.materials.append(mat)
    return ob

def probe(x, z):
    hit, p, _, _, ob, _ = scene.ray_cast(
        bpy.context.evaluated_depsgraph_get(), Vector((x,43,z))*FT, Vector((0,-1,0)))
    return (p.y/FT if hit else 0, ob.name if hit else None)

frames = material('Belmont blackened bronze rear joinery',(.045,.045,.041),.38)
reveal = material('Belmont warm cement window return',(.29,.27,.235),.66)
glass = material('Belmont shaded rear glazing',(.115,.16,.18),.21)
backdrop = material('Belmont warm interior return',(.30,.255,.205),.74)
for name,x,X,z,Z in cuts:
    cutter = box('Temporary rear opening',(x,37.30,z,X,39.28,Z))
    for ob in shell:
        mod = ob.modifiers.new('Rear cladding and wall opening','BOOLEAN')
        mod.operation = 'DIFFERENCE'
        mod.solver = 'EXACT'
        mod.object = cutter
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter,do_unlink=True)
    bpy.context.view_layer.update()
    for a,b in ((.24,.33),(.5,.5),(.76,.75)):
        p,o = probe(x+(X-x)*a,z+(Z-z)*b)
        assert p < 37.35, (name,p,o)
    trim=.115
    for a in (x,X-trim):
        box(name+' jamb',(a,37.68,z,a+trim,38.55,Z),frames)
    for a in (z,Z-trim):
        box(name+' rail',(x+trim,37.68,a,X-trim,38.55,a+trim),frames)
    box(name+' recessed glazing',(x+trim,38.14,z+trim,X-trim,38.20,Z-trim),glass)
    m=(x+X)/2
    box(name+' operable meeting stile',(m-.047,38.13,z+trim,m+.047,38.37,Z-trim),frames)
    box(name+' precast sill',(x-.12,37.93,z-.078,X+.12,38.57,z+.048),reveal)
    box(name+' interior shadow reveal',(x,36.96,z-.05,X,37.02,Z+.05),backdrop)

bpy.context.view_layer.update()
for x,z in ((2.2,3.6),(13.7,4.3),(17.35,17.0),(27.4,17.0)):
    p,o = probe(x,z)
    assert 38.32 < p < 38.58, (x,z,p,o) # cladding alongside apertures still intact
p = [ob.matrix_world@v.co for ob in scene.objects if ob.type=='MESH' for v in ob.data.vertices]
print('BOUNDS FT', [[round(f(q[i] for q in p)/FT,4) for i in range(3)] for f in (min,max)],flush=True)
bpy.ops.export_scene.gltf(filepath=str(root/'gh02-v2.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
