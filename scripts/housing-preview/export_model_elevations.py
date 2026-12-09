"""Derive scaled elevations directly from an existing verified source GLB.

blender -b --python-exit-code 1 --python export_model_elevations.py -- MODEL.glb OUTPUT_DIR [FRONT_QUARTER_TURNS]
"""
import hashlib
import json
from pathlib import Path
import sys

import bpy

args=sys.argv[sys.argv.index('--')+1:]
model,out=map(Path,args[:2])
out.mkdir(parents=True,exist_ok=False)
sys.path.insert(0,str(Path(__file__).resolve().parent/'plan-photo-source'))
from elevations import make_elevations
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(model.resolve()))
make_elevations(bpy.context.scene,out.resolve(),int(args[2]) if len(args)>2 else 0)
receipt=out/'elevation-views.json'
data=json.loads(receipt.read_text())
receipt.write_text(json.dumps({'sourceModelSha256':hashlib.sha256(model.read_bytes()).hexdigest(),
                               'views':data},indent=2)+'\n')
