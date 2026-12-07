"""Align the original Lockwood rear rooms to actual openings; preserve the street geometry and garage court.

blender -b --python-exit-code 1 --python rebuild_lockwood.py -- PLACEMENT_DIR
"""
import pathlib
import sys
import bpy
from mathutils import Vector

root = pathlib.Path(sys.argv[sys.argv.index('--') + 1])
FT=.3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'br01-v1.glb'))
wall=bpy.data.objects['Left living gable front']

def material(name,rgb,roughness=.7):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    node=m.node_tree.nodes['Principled BSDF']
    node.inputs['Base Color'].default_value=(*rgb,1)
    node.inputs['Roughness'].default_value=roughness
    return m

def box(name,x,y,z,X,Y,Z,m):
    positions=[(a*FT,b*FT,c*FT) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]]
    g=bpy.data.meshes.new(name)
    g.from_pydata(positions,[],[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
    g.update()
    ob=bpy.data.objects.new(name,g)
    bpy.context.collection.objects.link(ob)
    if m: ob.data.materials.append(m)
    return ob

glass=material('Lockwood clear shaded glazing',(.11,.17,.205),.19)
bpy.data.objects['Left living gable front window glazing'].data.materials[0]=glass
privacy=material('Lockwood satin privacy glazing',(.255,.294,.30),.40)
charcoal=material('Lockwood dark rear joinery',(.047,.049,.048),.51)
stone=material('Lockwood pale limestone sills',(.52,.49,.45),.75)
oak=material('Lockwood stained rear entry',(.237,.146,.070),.54)
concrete=material('Lockwood rear steps broom finish',(.33,.31,.28),.82)
metal=material('Lockwood natural brass pull',(.45,.32,.12),.40)

def opening(name,x,X,y,z,Z,kind=glass):
    cutter=box('Temporary rear opening cutter',x,y-.54,z,X,y+.55,Z,None)
    m=wall.modifiers.new('Deep masonry opening','BOOLEAN')
    m.operation='DIFFERENCE'
    m.solver='EXACT'
    m.object=cutter
    bpy.context.view_layer.objects.active=wall
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(cutter,do_unlink=True)
    for a in (x,X-.19):
        box(name+' recessed jamb',a,y-.24,z,a+.19,y+.30,Z,charcoal)
    for h in (z,Z-.19):
        box(name+' horizontal frame',x+.19,y-.24,h,X-.19,y+.29,h+.19,charcoal)
    box(name+' insert',x+.19,y-.07,z+.19,X-.19,y+.048,Z-.19,kind)
    if kind is oak:
        box('Rear kitchen entry light',x+.53,y+.049,z+3.8,X-.53,y+.079,Z-.53,glass)
        box('Rear kitchen pull',X-.49,y+.05,z+2.90,X-.36,y+.22,z+3.55,metal)
        box('Kitchen rear landing',x-.51,y+.2,0,X+.51,y+1.55,.76,concrete)
        box('Kitchen rear lower step',x-.51,y+1.55,0,X+.51,y+2.25,.38,concrete)
    else:
        c=(x+X)/2
        box(name+' center mullion',c-.055,y+.04,z+.19,c+.055,y+.185,Z-.19,charcoal)
        box(name+' projected limestone sill',x-.19,y-.17,z-.14,X+.19,y+.45,z+.02,stone)
    inverse=wall.matrix_world.inverted()
    point=Vector(((x+X)/2,y+.49,(z+Z)/2))
    p=inverse@(point*FT)
    ray=(inverse.to_3x3()@Vector((0,-1,0))).normalized()
    hit,q,*_=wall.ray_cast(p,ray)
    assert not hit or (wall.matrix_world@q/FT-point).length>.96, name

opening('Dining room rear window',5.4,14.6,31,3.5,9.6)
opening('Bedroom 3 rear window',5.4,14.6,31,14.2,19.8)
opening('Kitchen rear window',30,38.2,36.1,4.4,9.55)
opening('Kitchen rear entry',42.6,46.2,36.1,.80,8.55,oak)
opening('Upper rear landing window',43,48.8,36.1,14.4,19.9)
opening('Flex room garden window',53.4,61.6,38.15,3.75,9.5)
opening('Primary bath high-sill glazing',54.4,60.6,38.15,16.9,20.9,privacy)

bpy.context.view_layer.update()
p=[ob.matrix_world@v.co for ob in bpy.context.scene.objects if ob.type=='MESH' for v in ob.data.vertices]
print('Exterior bounds in model feet',[[round(f(q[i] for q in p)/FT,4) for i in range(3)] for f in (min,max)])
bpy.ops.export_scene.gltf(filepath=str(root/'br01-v2.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
