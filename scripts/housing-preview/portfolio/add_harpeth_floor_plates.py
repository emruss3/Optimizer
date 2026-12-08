"""Export Harpeth's actual conditioned floor plates into its placement mesh.

Use exportHarpethFloorPlates.ts for the canonical plan geometry. The inherited
lower roofs and detached garage are not occupied upstairs.
"""
from pathlib import Path
import json
import sys
import bpy

schedule, root = map(Path, sys.argv[sys.argv.index('--') + 1:])
spec = json.loads(schedule.read_text())
FT = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / 'br02-v5.glb'))
bpy.context.view_layer.update()
for o in list(bpy.context.scene.objects):
    if o.type != 'MESH':
        continue
    # Bake imported object transforms so the same GLB proof reader can measure
    # both the physical floor plates and the inherited facade in world space.
    matrix = o.matrix_world.copy()
    o.parent = None
    o.matrix_world.identity()
    if o.data.users != 1:
        o.data = o.data.copy()
    o.data.transform(matrix)
    o.data.update()
for o in list(bpy.context.scene.objects):
    if o.type == 'EMPTY':
        bpy.data.objects.remove(o, do_unlink=True)

floor_mat = bpy.data.materials.new('Harpeth interior structural floor')
floor_mat.diffuse_color = (.43, .375, .305, 1)
faces = [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
for i, floor in enumerate(spec['floors']):
    for j, cell in enumerate(floor['slabs']):
        x,y,X,Y = cell['box']
        z = floor['z']
        name = f'Harpeth plan plate {i:02d} {j:02d}'
        mesh = bpy.data.meshes.new(name)
        pts = [(a*FT,b*FT,c*FT) for c in (z-.22,z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))]
        mesh.from_pydata(pts, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        mesh.materials.append(floor_mat)
        obj['floor'] = i
        obj['areaUse'] = cell['use']
scene = bpy.context.scene
scene['stories'] = len(spec['floors'])
scene['coordinatedPlanFingerprint'] = spec['planFingerprint']
scene['conditionedSf'] = round(sum(f['conditionedSf'] for f in spec['floors']), 2)
scene['garageSf'] = 0
bpy.ops.export_scene.gltf(filepath=str(root / 'br02-v6.glb'), export_format='GLB',
                          export_extras=True, export_texcoords=True, export_normals=True)
