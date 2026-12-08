"""Raise Warwick's right Tudor roof and dormer while preserving both entries,
the same model envelope, the floor plan, and the inward garage and court.

blender -b --python-exit-code 1 --python refine_warwick_reference_height.py -- SOURCE.glb OUTPUT.glb
"""
from pathlib import Path
import sys
import bpy
import bmesh
from mathutils import Vector

source, output = map(Path,sys.argv[sys.argv.index('--')+1:])
ft=.3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
scene=bpy.context.scene
bpy.context.view_layer.update()

# Increase right wing eave and ridge together without making the upper dormer
# disproportionately tall. Keep the entry door and garage opening untouched.
no_change=('Link ','Right rear utility ','Court-side hyphen','Court-side link','Connection plinth',
           'Inward','Court-facing','Court approach')
# V5 retained thin vertical silhouettes of the old connector as part of its
# inherited base gable batches. They are redundant with the replacement link
# roof and become visible out of plane when the adjacent wing is raised.
for name in ('Dominant main street gable left roof','Dominant main street gable fascia'):
    obj=bpy.data.objects[name]
    mesh=bmesh.new()
    mesh.from_mesh(obj.data)
    for face in list(mesh.faces):
        xs=[(obj.matrix_world @ v.co).x/ft for v in face.verts]
        if all(abs(x-27.22)<.025 for x in xs) or all(abs(x-55.08)<.025 for x in xs):
            mesh.faces.remove(face)
    for vert in list(mesh.verts):
        if not vert.link_faces:
            mesh.verts.remove(vert)
    mesh.to_mesh(obj.data)
    mesh.free()
    obj.data.update()

edited=[]
for obj in scene.objects:
    if obj.type!='MESH' or obj.name.startswith(no_change):
        continue
    mat=obj.matrix_world
    inv=mat.inverted()
    count=0
    for v in obj.data.vertices:
        q=mat@v.co/ft
        if q.x<53.71 or q.y>39.35 or q.z<=8.99:
            continue
        rise=4.55*min(1,(q.z-8.99)/5.30)
        q.z+=rise
        v.co=inv@(q*ft)
        count+=1
    if count:
        obj.data.update()
        edited.append((obj.name,count))
bpy.context.view_layer.update()
dg=bpy.context.evaluated_depsgraph_get()
def cast(x,y,z,direction):
    hit, p, _, _, o, _=scene.ray_cast(dg,Vector((x,y,z))*ft,Vector(direction))
    assert hit,(x,y,z)
    return (p/ft,o.name)
for y in (-7.6,.4,8.4):
    point,name=cast(50,y,4.5,(1,0,0))
    assert abs(point.x-54.6)<.5 and name.startswith('Inward'),(y,point,name)
for x in (24.,25.):
    point,name=cast(x,-6,4.5,(0,1,0))
    assert (name == 'True window glazing' or 'entry' in name.lower()) and point.y>4.5,(point,name)
for names in ['Dominant main street gable left roof','True window glazing','East gable low eave gutter 0',
              'East gable connected downspout 0-0']:
    assert any(name==names for name,_ in edited),names
pts=[obj.matrix_world@v.co/ft for obj in scene.objects if obj.type=='MESH' for v in obj.data.vertices]
east_peak=max(p.z for p in pts if p.x>=54 and p.y<39.35)
west_peak=max(p.z for p in pts if p.x<29)
assert 31.1<east_peak<west_peak<=33.65,(east_peak,west_peak)
print(f'Right peak {east_peak:.3f} ft; left peak and maximum height {west_peak:.3f} ft')
print('Garage and independent recessed entry remain clear')
bpy.ops.export_scene.gltf(filepath=str(output),export_format='GLB',export_texcoords=True,export_normals=True,export_extras=True)
