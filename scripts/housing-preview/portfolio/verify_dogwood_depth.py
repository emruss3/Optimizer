"""Check street-facing depths against the exported planner geometry, in feet.

Run blender -b --python-exit-code 1 --python verify_dogwood_depth.py -- PATH/mj01-v5.glb
"""
import pathlib
import sys
import bpy
from mathutils import Vector

ft=.3048
model=pathlib.Path(sys.argv[sys.argv.index('--')+1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(model))
bpy.context.view_layer.update()
scene=bpy.context.scene
deps=bpy.context.evaluated_depsgraph_get()
measurements={
    'upper bedroom wall': (3.4,16,-2.80),
    'lower study wall': (3.4,5,-.80),
    'recessed limestone stair wall': (18.2,16,2.55),
    'garage wing masonry': (41.2,5,-.08),
    'left garage leaf': (35.6,4,.73),
    'right garage leaf': (46.97,4,.73),
}
for title,(x,z,expected) in measurements.items():
    hit,xyz,*_=scene.ray_cast(deps,Vector((x,-11,z))*ft,Vector((0,1,0)),distance=16*ft)
    assert hit,title
    actual=xyz.y/ft
    assert abs(expected-actual)<.08,(title,expected,actual)
    print(f'{title}: {actual:.3f} ft')
