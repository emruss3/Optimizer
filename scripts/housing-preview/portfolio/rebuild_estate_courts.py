"""Add original rear openings and detached-court geometry to Harpeth and Paddock.

blender -b --python-exit-code 1 --python rebuild_estate_courts.py -- PLACEMENT_DIR SLUG
All coordinates are model feet. Verify each newly opened wall by ray test before
exporting. The original source property and builder plans were not traced.
"""
import pathlib
import sys
import bpy
from mathutils import Vector

root, slug = sys.argv[sys.argv.index('--') + 1:]
root = pathlib.Path(root)
FT = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / f'{slug}-v1.glb'))

def mat(name, rgb, roughness, metallic=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    return material

def box(name, bounds, material=None):
    x, y, z, X, Y, Z = bounds
    verts = [(a * FT, b * FT, c * FT) for c in (z, Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if material:
        mesh.materials.append(material)
    return obj

frames = mat('Estate bronze joinery', (.09,.072,.047), .39, .28)
glass = mat('Estate blue-gray glazing', (.115,.15,.17), .19, .15)
sill = mat('Estate warm-cut limestone', (.47,.405,.32), .76)
stone = mat('Estate broomed stair concrete', (.43,.39,.32), .81)
service = mat('Estate painted service door', (.315,.275,.21), .53)

def opening(owner, label, x, X, y, z, Z, cut=.5, side=1, door=False, opaque=False, vertical=False):
    # y marks the wall center, not the surface. A ray inside the exterior
    # face must miss this wall after the opening is punched through.
    def oriented_box(name, bounds, material=None):
        a,b,c,A,B,C = bounds
        return box(name,(b,a,c,B,A,C) if vertical else bounds,material)
    cutter = oriented_box('Temporary aperture', (x,y-cut,z,X,y+cut,Z))
    mod = owner.modifiers.new('Architectural opening','BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.solver = 'EXACT'
    mod.object = cutter
    bpy.context.view_layer.objects.active = owner
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)
    outside = y + side * .31
    front, back = sorted((y - side * .09, outside))
    for a in (x,X-.115):
        oriented_box(label+' jamb', (a,front,z,a+.115,back,Z), frames)
    for a in (z,Z-.115):
        oriented_box(label+' rail', (x+.115,front,a,X-.115,back,a+.115), frames)
    panel_front,panel_back = sorted((y+side*.035,y+side*.095))
    oriented_box(label+(' leaf' if opaque else ' glazing'),
        (x+.115,panel_front,z+.115,X-.115,panel_back,Z-.115), service if opaque else glass)
    if not opaque:
        for i,a in enumerate((x+(X-x)/2,)):
            oriented_box(f'{label} mullion {i}', (a-.046,front,z+.1,a+.046,back,Z-.1), frames)
        if not door:
            a=z+(Z-z)*.45
            oriented_box(label+' meeting rail', (x+.115,front,a,X-.115,back,a+.08), frames)
    if not door:
        near,far = sorted((y-side*.08,y+side*.49))
        oriented_box(label+' limestone sill', (x-.16,near,z-.12,X+.16,far,z+.025), sill)
    else:
        near,far = sorted((y-side*.115,y+side*.22))
        oriented_box(label+' limestone threshold', (x-.075,near,z-.07,X+.075,far,z+.01), sill)
    assert owner.data.polygons, label
    inv = owner.matrix_world.inverted()
    pos = Vector((x+.28,y+side*(cut-.03),(z+Z)/2))*FT
    direction = Vector((0,-side,0))
    if vertical:
        pos.x,pos.y = pos.y,pos.x
        direction.x,direction.y = direction.y,direction.x
    hit,p,*_ = owner.ray_cast(inv@pos,(inv.to_3x3()@direction).normalized())
    assert not hit or ((owner.matrix_world@p)[0 if vertical else 1]/FT-y)*side < -cut, label

def stair(label, x, X, y, top, run, count):
    for i in range(count):
        box(f'{label} tread {i+1}', (x,y,0,X,y+run*.9*(i+1),top*(count-i)/count), stone)

if slug == 'ga01':
    wall = bpy.data.objects['Full body porch villa front']
    # Moving this detached volume back maintains useful clear ground at
    # both pedestrian entries, without changing the street-facing house.
    for tag in ('Garage slab','Framed overhead door panel','Stone garage head','Accessory shingle gable'):
        bpy.data.objects[tag].location.y += 4*FT
    bpy.context.view_layer.update()
    for label,x,X,z,Z,door in [
        ('Kitchen garden pair',4.55,10.7,4.4,9.2,False),
        ('Dining French door',21.25,26.5,1.45,9.0,True),
        ('Primary suite garden pair',5.1,11.35,13.45,18.5,False),
        ('Bonus room garden pair',19.2,25.6,13.45,18.5,False),
    ]:
        opening(wall,label,x,X,38,z,Z,door=door)
    for label,a,A,f,z,Z,side in [
        ('Study side pair',3.15,8.55,28.2,3.6,9.15,1),
        ('Dining side pair',30.5,35.9,28.2,3.6,9.15,1),
        ('Bedroom 3 side pair',3.25,8.65,28.24,13.45,18.5,1),
        ('Bonus room side pair',29.75,35.4,28.2,13.45,18.5,1),
        ('Primary suite west pair',30.6,36.2,0,13.45,18.5,-1),
    ]:
        opening(wall,label,a,A,f,z,Z,side=side,vertical=True)
    box('Dining garden landing', (20.65,38.2,0,27.1,41.3,1.39), stone)
    stair('Garden stair',20.65,27.1,41.3,1.04,1.0,3)
    garage = bpy.data.objects['Garage slab']
    opening(garage,'Court garage service door',22.0,25.5,46,.17,7.25,side=-1,door=True,opaque=True)
    box('Court garage pedestrian landing', (21.4,44.75,0,26.1,46.1,.13), stone)

elif slug == 'br02':
    wall = bpy.data.objects['Far left low wing front']
    for label,x,X,y,z,Z,door in [
        ('Garden room west exit',4.1,8.6,32,.75,8.55,True),
        ('Scullery service window',15.75,20.45,38.6,4.2,8.55,False),
        ('Breakfast garden trio',28.35,35.15,38.8,3.35,9.55,False),
        ('Great room terrace French doors',49.6,58.55,44,.78,9.5,True),
        ('Great room west garden pair',41.75,47.1,44,3.5,9.55,False),
        ('Great room east garden pair',61.85,67.6,44,3.5,9.55,False),
        ('Back bedroom garden pair',41.7,47.8,44,16.45,21.8,False),
        ('Upper gallery garden pair',51.15,57.3,44,16.45,21.8,False),
        ('Bonus room garden pair',61.35,67.45,44,16.45,21.8,False),
        ('Primary bedroom garden pair',74.4,82.7,40.45,3.3,10.15,False),
    ]:
        opening(wall,label,x,X,y,z,Z,door=door)
    for label,a,A,f,z,Z,side in [
        ('Lounge west pair',9.25,14.6,0,3.4,9.7,-1),
        ('Garden room west pair',21.4,27.7,0,3.4,9.7,-1),
        ('Guest bath east window',17.5,21.5,97,5.5,9,1),
        ('Primary bath east window',33.2,37.2,97,5.5,9,1),
    ]:
        opening(wall,label,a,A,f,z,Z,side=side,vertical=True)
    box('West garden landing', (3.4,32.2,0,9.35,35.5,.70), stone)
    stair('West garden stair',3.4,9.35,35.5,.35,1.2,1)
    box('Great room terrace landing', (48.9,44.2,0,59.25,47.55,.72), stone)
    stair('Great room terrace stair',48.9,59.25,47.55,.36,1.2,1)
    opening(bpy.data.objects['Garage slab'],'Estate garage service door',-35.5,-32,43,.17,7.25,side=-1,door=True,opaque=True)
    box('Estate garage pedestrian landing', (-36.05,41.65,0,-31.45,43.1,.14), stone)
else:
    raise ValueError(slug)

bpy.context.view_layer.update()
points=[o.matrix_world@v.co for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
print('BOUNDS FT',[[round(fn(q[i] for q in points)/FT,4) for i in range(3)] for fn in (min,max)],flush=True)
bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v2.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
