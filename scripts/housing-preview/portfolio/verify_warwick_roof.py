"""Check Warwick's actual cross-gable, daylight openings and retained thresholds."""
from pathlib import Path
import math
import sys
import bpy
from mathutils import Vector

FT=.3048
asset=Path(sys.argv[sys.argv.index('--')+1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(asset))
scene=bpy.context.scene
dg=bpy.context.evaluated_depsgraph_get()

def probe(point,direction,prefix,axis,at):
    hit,where,_,_,obj,_=scene.ray_cast(dg,Vector(point)*FT,Vector(direction),distance=60*FT)
    assert hit and obj.name.startswith(prefix),(point,obj.name if hit else 'no hit')
    assert abs(where[axis]/FT-at)<.12,(point,where/FT,at)

for x in (59,62,67,71,76):
    probe((x,-22,23.2),(0,1,0),'Warwick dormer wide attic glazing',1,-11.42)
probe((50,-4.1,20.6),(1,0,0),'Warwick court attic window glazing',0,54.83)
for y in (-7.6,.4,8.4):
    probe((50,y,4.3),(1,0,0),'Plan aperture 00 04 garage panel',0,54.87)
roof=bpy.data.objects['Warwick garage rear pitch']
xyz=[roof.matrix_world@v.co/FT for v in roof.data.vertices]
peak=sorted({(round(p.x,3),round(p.y,3)) for p in xyz if p.z>31.6})
assert len(peak)==2 and abs(peak[0][1]-peak[1][1])<.01
assert abs(peak[0][0]-peak[1][0])>26
assert math.isclose(scene['conditionedSf'],5391.58,abs_tol=.001)
print('Warwick cross-gable, 6 open glazing sightlines and 3 unchanged garage probes passed')
