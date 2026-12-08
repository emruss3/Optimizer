"""Remove the buried garage roof from inside Gladeview's upper storey."""
from pathlib import Path
import sys
import bmesh
import bpy
from mathutils import Vector

root=Path(sys.argv[sys.argv.index('--')+1])
FT=.3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'mj02-v4.glb'))
scene=bpy.context.scene
bpy.context.view_layer.update()
obj=bpy.data.objects['Rear navy second story slope']
if obj.data.users>1:
    obj.data=obj.data.copy()
transform=obj.matrix_world.copy()
bm=bmesh.new()
bm.from_mesh(obj.data)
bm.transform(transform)
# The west upper story starts at x=2 ft and y=4 ft. Bisect the
# original roof so the front gable and exposed west eave are retained.
planes=[((x*FT,0,0),(1,0,0)) for x in (2,26.7,32.7)]+[((0,y*FT,0),(0,1,0)) for y in (2.3,4)]
for point,normal in planes:
    bmesh.ops.bisect_plane(bm,geom=[*bm.verts,*bm.edges,*bm.faces],dist=.00001,
                          plane_co=point,plane_no=normal)
def buried(face):
    q=face.calc_center_median()/FT
    inside_upper = q.x>2.001 and (
        q.y>4.001 or (26.701<q.x<32.699 and q.y>2.301) or (q.x>32.701 and q.y>-.969)
    )
    if not inside_upper: return False
    pts=[v.co/FT for v in face.verts]
    garage=all(9.9<v.z<16.7 and v.x<=25.15 and v.y<=18.45 for v in pts)
    portico=all(10.7<v.z<13.41 and 23.86<v.x<=33.34 and -.57<v.y<=14.73 for v in pts)
    return garage or portico
covered=[f for f in bm.faces if buried(f)]
assert len(covered)>=4,len(covered)
bmesh.ops.delete(bm,geom=covered,context='FACES')
bm.transform(transform.inverted())
bm.to_mesh(obj.data)
bm.free()
obj.data.update()
bpy.context.view_layer.update()
dg=bpy.context.evaluated_depsgraph_get()
up=Vector((0,0,1))
for x in (4.43,8.75,13.07,17.10,19.95,22.80):
    hit,p,_,_,_,_=scene.ray_cast(dg,Vector((x,8.75,11.25))*FT,up,distance=48*FT)
    assert hit and p.z/FT>18.5,(x,p.z/FT)
for x,y in ((27.78,3.55),(31.62,5.78),(25.09,11.77),(31.90,11.77)):
    hit,p,_,_,_,_=scene.ray_cast(dg,Vector((x,y,10.75))*FT,up,distance=48*FT)
    assert hit and p.z/FT>18.5,(x,y,p.z/FT)
for x in (4.43,8.75,13.07,17.10,19.95,22.80):
    # The same pitch must still cover the exposed portion of the garage.
    hit,p,_,_,roof,_=scene.ray_cast(dg,Vector((x,1,9.5))*FT,up,distance=48*FT)
    assert hit and p.z/FT<17 and roof==obj,(x,p.z/FT)
print('Gladeview rooms and landings clear low roofs; garage front pitch retained')
bpy.ops.export_scene.gltf(filepath=str(root/'mj02-v5.glb'),export_format='GLB',
                          export_extras=True,export_texcoords=True,export_normals=True)
