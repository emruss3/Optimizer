"""Dogwood placement revision 2. Operates on the V1 model with its street detail intact.

blender -b --python-exit-code 1 --python rebuild_dogwood.py -- PLACEMENT_DIR
The geometry is original, informed by the four-bedroom Landon room program.
"""
import pathlib
import sys
import bpy
from mathutils import Vector

root = pathlib.Path(sys.argv[sys.argv.index('--') + 1])
FT = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'mj01-v1.glb'))
original = [ob for ob in bpy.context.scene.objects if ob.type=='MESH']
for ob in original:
    m = ob.matrix_world.copy()
    inv = m.inverted()
    for vertex in ob.data.vertices:
        p=m@vertex.co
        p.x += max(p.x-30.2*FT,0)*3.6/18.6
        p.y += max(p.y,0)*.15
        vertex.co=inv@p
    ob.data.update()
bpy.context.view_layer.update()

def material(name, rgb, roughness):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    node=m.node_tree.nodes['Principled BSDF']
    node.inputs['Base Color'].default_value=(*rgb,1)
    node.inputs['Roughness'].default_value=roughness
    return m

def box(name, bounds, m=None):
    x,y,z,X,Y,Z=bounds
    vertices=[(a*FT,b*FT,c*FT) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]]
    g=bpy.data.meshes.new(name)
    g.from_pydata(vertices,[],[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
    g.update()
    o=bpy.data.objects.new(name,g)
    bpy.context.collection.objects.link(o)
    if m:g.materials.append(m)
    return o

brick=bpy.data.objects['Left masonry front wing front']
stone=bpy.data.objects['Central stone window stair bay front']
frames=material('Dogwood rear warm white joinery',(.58,.54,.46),.52)
glass=material('Dogwood shaded rear glazing',(.11,.16,.185),.22)
sill=material('Dogwood ashlar sills',(.44,.4,.34),.76)
stoop=material('Dogwood broom finish concrete',(.45,.43,.38),.8)
def opening(name, owner, x, X, y, z, Z, entry=False):
    c=box('Temporary aperture',(x,y-.48,z,X,y+.55,Z))
    b=owner.modifiers.new('Dress opening', 'BOOLEAN')
    b.operation='DIFFERENCE';b.solver='EXACT';b.object=c
    bpy.context.view_layer.objects.active=owner
    bpy.ops.object.modifier_apply(modifier=b.name)
    bpy.data.objects.remove(c,do_unlink=True)
    for a in (x,X-.16):
        box(name+' jamb',(a,y-.12,z,a+.16,y+.18,Z),frames)
    for a in (z,Z-.16):
        box(name+' rail',(x+.16,y-.12,a,X-.16,y+.18,a+.16),frames)
    box(name+' glazing',(x+.16,y-.06,z+.16,X-.16,y+.01,Z-.16),glass)
    k=(x+X)/2
    box(name+' mullion',(k-.06,y+.01,z+.15,k+.06,y+.13,Z-.15),frames)
    if not entry:
        box(name+' ashlar sill',(x-.16,y-.16,z-.14,X+.16,y+.42,z+.03),sill)
    assert owner.data.polygons, 'Cut removed the wall mesh'
    inv=owner.matrix_world.inverted()
    pos=inv@(Vector(((x+X)/2,y+.49,(z+Z)/2))*FT)
    direction=(inv.to_3x3()@Vector((0,-1,0))).normalized()
    hit,q,*_=owner.ray_cast(pos,direction)
    assert not hit or (owner.matrix_world@q).y/FT < y-.52,name

opening('Primary room rear',brick,4.3,11.3,43.7,3.0,8.0)
opening('Bedroom 3 rear',brick,4.6,11.6,43.7,13.0,18.0)
opening('Kitchen patio French door',stone,20.3,26.7,43.355,.65,8.0,True)
opening('Upper loft rear',stone,20.3,26.7,43.355,13.0,18.0)
opening('Great room rear',brick,36.3,46.3,43.608,3.15,8.05)
opening('Flex room rear',brick,37,45.2,43.608,13.0,18.0)
box('Rear garden landing',(19.6,43.37,0,27.4,45.7,.58),stoop)
box('Rear garden step',(19.6,45.7,0,27.4,46.8,.29),stoop)

bpy.context.view_layer.update()
p=[ob.matrix_world@v.co for ob in bpy.context.scene.objects if ob.type=='MESH' for v in ob.data.vertices]
print('BOUNDS FT', [[round(f(q[i] for q in p)/FT,4) for i in range(3)] for f in (min,max)],flush=True)
bpy.ops.export_scene.gltf(filepath=str(root/'mj01-v2.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
