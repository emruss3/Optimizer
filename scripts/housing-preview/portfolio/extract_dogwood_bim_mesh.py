"""Read the final exported GLB and package actual world-space meshes for IFC."""
from hashlib import sha256
import json
from pathlib import Path
import sys
import bpy

model,output=map(Path,sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(model))
meshes={}
for ob in bpy.context.scene.objects:
    if ob.type!='MESH':continue
    ob.data.calc_loop_triangles()
    meshes[ob.name]={
        'vertices':[[round(v,7) for v in ob.matrix_world@p.co] for p in ob.data.vertices],
        'faces':[list(t.vertices) for t in ob.data.loop_triangles],
    }
output.write_text(json.dumps({'meshSha256':sha256(model.read_bytes()).hexdigest(),'meshes':meshes},separators=(',',':')))
