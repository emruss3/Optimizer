"""Run with Blender and pass the V5 and V6 GLBs after --."""
import sys
import bpy
from mathutils import Vector
ft=.3048
old,new=sys.argv[sys.argv.index('--')+1:]
def check(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    sc=bpy.context.scene; bpy.context.view_layer.update()
    dg=bpy.context.evaluated_depsgraph_get()
    def ray(x,z):
        hit,p,_,_,ob,_=sc.ray_cast(dg,Vector((x,-25,z))*ft,Vector((0,1,0)))
        assert hit, (x,z)
        return ob.name, round(p.y/ft,4)
    objs = [o for o in sc.objects if o.type=='MESH']
    coords = [o.matrix_world@v.co/ft for o in objs for v in o.data.vertices]
    bounds = [[round(f(v[i] for v in coords),5) for i in range(3)] for f in (min,max)]
    threshold = {}
    for name in ['Recessed garage door','Separate recessed entry leaf']:
        ob=bpy.data.objects[name]
        threshold[name]=sorted(tuple(round(x/ft,6) for x in ob.matrix_world@v.co) for v in ob.data.vertices)
    upper=[ray(x,z)[0] for x in (7.13,9.34,10.95,18.23,20.38,22.03) for z in (19.8,20.7)]
    return bounds,threshold,upper,[ray(x,z) for x,z in ((2.1,4.2),(14.6,.54),(14.6,4.6))]
b1,t1,g1,p1=check(old)
b2,t2,g2,p2=check(new)
assert b1==b2, (b1,b2)
assert t1==t2
oldGlazing=sum(n=='Upper framed glazing aperture glass' for n in g1)
newGlazing=sum(n=='Upper framed glazing aperture glass' for n in g2)
assert oldGlazing==0 and newGlazing==12, (oldGlazing,newGlazing,g2)
assert p1[:2]==p2[:2], (p1,p2)
assert p2[2][0].startswith('Flush sectional leaf'), (p1,p2)
print('bounds unchanged:',b2)
print('original pedestrian and garage threshold meshes unchanged')
print('taller glass apertures:',oldGlazing,'->',newGlazing,'samples')
print('street rays:',p2)
