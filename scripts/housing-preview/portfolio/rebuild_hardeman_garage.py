"""Replace Hardeman V1's detached garage with the original three-bay V2 study.

blender -b --python-exit-code 1 --python rebuild_hardeman_garage.py -- PLACEMENT_DIR
The rear openings follow the original Hardeman layout sketch. This is not a reproduction of the source house or garage.
"""
import pathlib
import sys
import bpy

root = pathlib.Path(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / 'fr02-v1.glb'))
garage_mats = {'Garage masonry', 'Recessed garage sectional', 'Garage frame and fascia', 'Accessory roof shingles'}
for ob in list(bpy.context.scene.objects):
    if ob.type == 'MESH' and any(m.name in garage_mats for m in ob.data.materials if m):
        bpy.data.objects.remove(ob, do_unlink=True)

def mat(name, color):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes.get('Principled BSDF')
    n.inputs['Base Color'].default_value = (*color, 1)
    n.inputs['Roughness'].default_value = .72
    return m

wall = mat('Garage light lap siding', (.63, .63, .57))
trim = mat('Garage painted trim', (.73, .72, .66))
roof = mat('Garage dark roof', (.052, .058, .064))
panel = mat('Garage panel', (.35, .37, .36))
slab = mat('Garage concrete', (.33, .32, .29))

def mesh(name, vertices, faces, material):
    data = bpy.data.meshes.new(name)
    data.from_pydata([[a*.3048, b*.3048, c*.3048] for a,b,c in vertices], [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    return obj

def box(name,x,y,z,X,Y,Z,mat):
    verts = [(a,b,c) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]]
    return mesh(name,verts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

before_garage = set(bpy.context.scene.objects)
width=31.5
doors=[(1.5,17.5),(19.5,28)]
box('Three bay slab',0,42,-.1,width,66,.13,slab)
box('South garage wall',0,42,.13,width,42.45,10,wall)
for a,b in ((0,.45),(width-.45,width)):
    box('Garage side wall',a,42,.13,b,66,10,wall)
for a,b in ((0,1.5),(17.5,19.5),(28,width)):
    box('Garage rear return',a,65.60,.13,b,66,10,wall)
for lo,hi in doors:
    box('Garage header',lo,65.60,7.65,hi,66,10,wall)
    for a in (lo,hi-.17):
        box('Garage jamb',a,65.84,.13,a+.17,66.07,7.65,trim)
    box('Garage head trim',lo-.12,65.84,7.48,hi+.12,66.07,7.7,trim)
    for i in range(4):
        z=.135+i*1.84
        box('Recessed sectional panel',lo+.19,65.83,z,hi-.19,65.98,z+1.80,panel)
for i in range(13):
    z=.53+i*.55
    for a,b in ((0,.055),(width-.055,width)):
        box('Garage siding shadow line',a,42.15,z,b,65.85,z+.035,trim)
cx=width/2
mesh('Garage gable walls', [(0,42,9.97),(width,42,9.97),(cx,42,15),
                           (0,66,9.97),(width,66,9.97),(cx,66,15)], [(0,1,2),(5,4,3)],wall)
for a,b,za,zb in ((-.65,cx,9.86,15),(cx,width+.65,15,9.86)):
    mesh('Garage shingle roof',[(a,41.35,za),(b,41.35,zb),(b,66.65,zb),(a,66.65,za)],[(0,1,2,3)],roof)
for ob in bpy.context.scene.objects:
    if ob not in before_garage:
        ob.location.y += 6 * .3048

# Rear openings correspond to the original plan datum: primary suite, rear hall,
# upstairs bedroom and flex room. Preserve the authored street model unchanged.
from mathutils import Vector

house = bpy.data.objects.get('Traditional two-story square front')
assert house is not None
glass = mat('Rear clear glazing', (.09,.15,.18))
glass.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = .20
jamb = mat('Rear charcoal window frames', (.045,.046,.043))
door = mat('Rear warm charcoal door', (.18,.16,.14))

def cut_and_frame(label, a, b, lo, hi, material):
    cutter = box('Temporary rear opening',a,37.55,lo,b,38.6,hi,None)
    mod = house.modifiers.new('Hardeman rear reveal', 'BOOLEAN')
    mod.operation = 'DIFFERENCE'
    mod.solver = 'EXACT'
    mod.object = cutter
    bpy.context.view_layer.objects.active = house
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter,do_unlink=True)
    for x in (a,b-.15):
        box(label+' side frame',x,37.92,lo,x+.15,38.13,hi,jamb)
    for z in (lo,hi-.15):
        box(label+' rail',a+.15,37.92,z,b-.15,38.13,z+.15,jamb)
    box(label,a+.15,38.00,lo+.15,b-.15,38.08,hi-.15,material)
    # The masonry mesh must no longer occlude the aperture.
    inverse = house.matrix_world.inverted()
    pos = inverse @ (Vector(((a+b)/2,38.54,(lo+hi)/2))*.3048)
    v = inverse.to_3x3() @ Vector((0,-1,0))
    hit,q,*_ = house.ray_cast(pos,v.normalized())
    assert not hit or (house.matrix_world @ q).y/.3048 < 37.52, label

cut_and_frame('Primary rear glazing',4.75,10.75,5.25,10.75,glass)
cut_and_frame('Rear entry leaf',22.4,25.6,3.11,10.4,door)
cut_and_frame('Upper bedroom rear glazing',6,12,15.15,20.8,glass)
cut_and_frame('Upper flex rear glazing',20.3,26.3,15.15,20.8,glass)
for i in range(6):
    box('Rear mud hall step',22.30,38+i*.7,0,25.7,38+(i+1)*.7,3.11*(6-i)/6,slab)
out = root / 'fr02-v2.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_texcoords=True,export_normals=True)
