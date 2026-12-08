"""Add plan-derived physical floor plates without changing visible placement outlines."""
import json
from pathlib import Path
import sys
import bpy
from mathutils import Matrix

root, schedule=map(Path,sys.argv[sys.argv.index('--')+1:])
FT=.3048
FACES=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]

def plate(name, slab, z, story, material):
    l,f,r,b=slab['box']
    xyz=[(x*FT,y*FT,h*FT) for h in (z-.21,z) for x,y in ((l,f),(r,f),(r,b),(l,b))]
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(xyz,[],FACES)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(material)
    obj['floor']=story
    obj['areaUse']=slab['use']

for spec in json.loads(schedule.read_text()).values():
    slug,prior,rev=(spec[k] for k in ('slug','prior','revision'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/f'{slug}-v{prior}.glb'))
    bpy.context.view_layer.update()
    scene=bpy.context.scene
    # Apply the imported node coordinates for our independent geometry reader.
    worlds={o.name:o.matrix_world.copy() for o in scene.objects if o.type=='MESH'}
    for name,world in worlds.items():
        o=bpy.data.objects[name]
        o.parent=None
        o.matrix_world=Matrix.Identity(4)
        if o.data.users!=1: o.data=o.data.copy()
        o.data.transform(world)
        o.data.update()
    for o in list(scene.objects):
        if o.type=='EMPTY': bpy.data.objects.remove(o,do_unlink=True)
    floor=bpy.data.materials.new('Interior floor plate finish')
    floor.diffuse_color=(.46,.39,.32,1)
    for i,f in enumerate(spec['floors']):
        for j,s in enumerate(f['slabs']):
            plate(f'Physical floor plate {i+1}.{j+1}',s,f['z'],i,floor)
    scene['stories']=len(spec['floors'])
    scene['coordinatedPlanFingerprint']=spec['planFingerprint']
    scene['conditionedSf']=round(sum(f['conditionedSf'] for f in spec['floors']),2)
    scene['garageSf']=round(sum(f['garageSf'] for f in spec['floors']),2)
    bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v{rev}.glb'),export_format='GLB',
                              export_texcoords=True,export_normals=True,export_extras=True)
    print('Released plates',slug,rev,scene['conditionedSf'])
