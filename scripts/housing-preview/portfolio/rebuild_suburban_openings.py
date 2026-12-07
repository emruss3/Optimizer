"""Build original rear openings for the two suburban placement studies.

Use Blender 4.x:
  blender -b -t 2 --python-exit-code 1 -P rebuild_suburban_openings.py -- PLACEMENT_DIR ga02 mj02

World coordinates below use the same feet datum as the corresponding floor diagrams.
"""
import pathlib
import sys

import bpy
from mathutils import Vector

ROOT, *SLUGS = sys.argv[sys.argv.index('--') + 1:]
ROOT = pathlib.Path(ROOT)
FT = 0.3048


def finish(name, rgb, roughness, metallic=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    return material


def box(name, bounds, material=None):
    x, y, z, X, Y, Z = bounds
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(a*FT, b*FT, c*FT) for c in (z, Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]],
                    [], [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        mesh.materials.append(material)
    return obj


def open_window(name, owner, x, X, y, z, Z, kind='window', divisions=2, cladding=()):
    # Cut through the full wall and any lapped shell immediately behind it.
    cutter = box('Aperture cutter', (x,y-.85,z,X,y+.7,Z))
    for wall in (owner, *cladding):
        cut = wall.modifiers.new('Actual rough opening', 'BOOLEAN')
        cut.operation, cut.solver, cut.object = 'DIFFERENCE', 'EXACT', cutter
        cut.use_self = wall.name == 'Right front Colonial gable front'
        bpy.context.view_layer.objects.active = wall
        bpy.ops.object.modifier_apply(modifier=cut.name)
    bpy.data.objects.remove(cutter, do_unlink=True)

    for a in (x, X-.14):
        box(name+' jamb', (a,y-.43,z,a+.14,y+.09,Z), trim)
    for a in (z, Z-.14):
        box(name+' head and sill', (x+.14,y-.43,a,X-.14,y+.09,a+.14), trim)
    box(name+' depth in window well', (x+.14,y-.44,z+.14,X-.14,y-.35,Z-.14), shadow)
    for i in range(divisions):
        a = x+.15+i*(X-x-.30)/divisions
        b = x+.15+(i+1)*(X-x-.30)/divisions
        box(name+' low-e glass panel', (a+.04,y-.21,z+.17,b-.04,y-.18,Z-.17), glass)
        if i:
            box(name+' structural mullion', (a-.075,y-.23,z+.13,a+.075,y+.01,Z-.13), trim)
    if kind == 'window':
        box(name+' sash rail', (x+.14,y-.19,(z+Z)/2-.055,X-.14,y-.03,(z+Z)/2+.055), trim)
        box(name+' precast sloped sill', (x-.15,y-.15,z-.115,X+.15,y+.32,z+.035), sill)
    else:
        box(name+' metal threshold', (x-.02,y-.17,z-.045,X+.02,y+.24,z+.042), threshold)
        k=(x+X)/2-.33
        box(name+' door handle', (k,y-.05,z+2.9,k+.095,y+.14,z+3.32), threshold)

    # Verify daylight passes through the rough opening and the adjacent wall remains.
    bpy.context.view_layer.update()
    inv=owner.matrix_world.inverted()
    inward=(inv.to_3x3()@Vector((0,-1,0))).normalized()
    for px, opened in [((x+X)/2,True), (x-.17,False)]:
        origin=inv@(Vector((px,y+.57,(z+Z)/2))*FT)
        hit, local, *_=owner.ray_cast(origin, inward)
        hit_near_wall=hit and (owner.matrix_world@local).y/FT>y-.78
        assert hit_near_wall != opened, (name,px,opened, (owner.matrix_world@local).y/FT if hit else None)


def stoop(x, X, y, z):
    box('Broom-finished landing', (x,y,0,X,y+4.65,z), concrete)
    box('Landing bottom tread', (x,y+4.65,0,X,y+5.75,z/2), concrete)
    for a in (x+.35, X-.45):
        box('Landing tool-joint', (a,y+.09,z-.011,a+.019,y+4.61,z+.003), joint)


def station():
    brick=bpy.data.objects['Integrated first floor and garage front']
    siding=bpy.data.objects['Main shared second-story body front']
    open_window('Great room triple',brick,2.75,10.75,41.24,2.63,8.20,divisions=3)
    open_window('Dining sliding door',brick,14.0,20.7,41.24,.56,8.20,kind='door')
    open_window('Kitchen sink window',brick,25.1,30.9,41.24,4.40,8.20)
    open_window('Bedroom three rear',siding,3.80,9.30,41.24,13.20,18.20)
    open_window('Bedroom four rear',siding,24.2,30.15,41.24,13.20,18.20)
    stoop(12.8,21.9,41.23,.49)


def glade():
    blue=bpy.data.objects['Rear navy second story front']
    cream=bpy.data.objects['Right front Colonial gable front']
    open_window('Kitchen sink window',blue,5.4,11.5,42.25,4.35,8.2)
    open_window('Dining sliding doors',blue,14.2,21.0,42.25,.69,8.2,kind='door')
    open_window('Family room rear',cream,36.5,45.3,38.27,2.91,8.76,divisions=3)
    open_window('Bedroom three rear',blue,5.2,11.7,42.25,13.05,18.55)
    open_window('Bedroom four rear',blue,19.5,25.7,42.25,13.05,18.55)
    open_window('Upper game room rear',cream,36.9,45.0,38.27,13.10,18.6)
    stoop(12.9,22.1,42.24,.62)


for slug in SLUGS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/f'{slug}-v1.glb'))
    trim=finish('Back elevation warm painted trim',(.64,.61,.54),.42)
    glass=finish('Back elevation insulated reflective glass',(.10,.145,.165),.22,.23)
    shadow=finish('Glazing interior shadow',(.035,.04,.04),.93)
    sill=finish('Back elevation precast limestone',(.42,.385,.32),.73)
    threshold=finish('Back elevation dark bronze',(.10,.076,.050),.36,.53)
    concrete=finish('Back stoop broom-finish concrete',(.43,.41,.36),.79)
    joint=finish('Back stoop tooled control joint',(.27,.26,.23),.88)
    {'ga02':station,'mj02':glade}[slug]()
    bpy.context.view_layer.update()
    p=[o.matrix_world @ v.co for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
    print(slug, 'BOUNDS FT', [[round(f(q[i] for q in p)/FT,4) for i in range(3)] for f in (min,max)], flush=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/f'{slug}-v2.glb'),export_format='GLB',
                              export_texcoords=True,export_normals=True)
