"""Trim the buried exterior return from inside Paddock's upstairs."""
from pathlib import Path
import sys
import bmesh
import bpy
from mathutils import Vector

root=Path(sys.argv[sys.argv.index('--')+1])
FT=.3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'ga01-v4.glb'))
scene=bpy.context.scene
bpy.context.view_layer.update()
obj=bpy.data.objects['Full body porch villa front']
if obj.data.users>1:
    obj.data=obj.data.copy()
matrix=obj.matrix_world.copy()
bm=bmesh.new()
bm.from_mesh(obj.data)
bm.transform(matrix)
bmesh.ops.bisect_plane(bm,geom=[*bm.verts,*bm.edges,*bm.faces],dist=.00001,
                      plane_co=(0,0,0),plane_no=(0,1,0))
def buried(f):
    if f.calc_center_median().y<=.001*FT: return False
    pts=[v.co/FT for v in f.verts]
    side=all(11.72<v.x<12.24 and 11.64<v.z<20.80 and v.y<=18.05 for v in pts)
    rear=all(11.97<v.x<28.29 and 11.64<v.z<20.80 and 17.79<v.y<18.29 for v in pts)
    return side or rear

covered=[f for f in bm.faces if buried(f)]
assert len(covered)>=4,len(covered)
bmesh.ops.delete(bm,geom=covered,context='FACES')
bm.transform(matrix.inverted())
bm.to_mesh(obj.data)
bm.free()
obj.data.update()
bpy.context.view_layer.update()
dep=bpy.context.evaluated_depsgraph_get()
for y in (2.12,5.9,9.68):
    hit,point,*_=scene.ray_cast(dep,Vector((11.89,y,10.75))*FT,Vector((0,0,1)),distance=48*FT)
    assert hit and point.z/FT>18,(y,point.z/FT)
for x in (12.86,19.41,25.65):
    hit,point,*_=scene.ray_cast(dep,Vector((x,17.98,10.75))*FT,Vector((0,0,1)),distance=48*FT)
    assert hit and point.z/FT>18,(x,point.z/FT)
print('Paddock projecting exterior returns clear bedroom, stair and hall')
bpy.ops.export_scene.gltf(filepath=str(root/'ga01-v5.glb'),export_format='GLB',
                          export_extras=True,export_texcoords=True,export_normals=True)
