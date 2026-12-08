"""Close the missing Station Creek street wall without moving either threshold.

The entry and garage are separate openings. Rev 4 contains their leaves but
has no front masonry in the non-aperture spans below the second floor.
"""
from pathlib import Path
import sys
import bpy
from mathutils import Vector

root = Path(sys.argv[sys.argv.index('--') + 1])
FT = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / 'ga02-v4.glb'))
brick = bpy.data.materials['creambrick']

def masonry(name, lo, hi, bottom, top, y=-.015, Y=.51, material=brick):
    points = [(x, depth, z) for z in (bottom, top) for x, depth in ((lo,y),(hi,y),(hi,Y),(lo,Y))]
    faces = [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    m = bpy.data.meshes.new(name)
    m.from_pydata([tuple(a * FT for a in p) for p in points], [], faces)
    m.update()
    o = bpy.data.objects.new(name, m)
    bpy.context.collection.objects.link(o)
    m.materials.append(material)
    uv = m.uv_layers.new()
    for face in m.polygons:
        for idx in face.loop_indices:
            x, depth, z = points[m.loops[idx].vertex_index]
            u = depth if abs(face.normal.x) > .5 else x
            uv.data[idx].uv = (u / 4, z / 4)

# These X cuts are the entry and overhead leaf edges in the paired floor plan.
for i, (left, right) in enumerate(((0,3.48),(7.46,12.10),(31.30,33.60))):
    masonry(f'Station front masonry pier {i + 1}', left, right, .49, 11.09)
for i, (left, right, head) in enumerate(((3.48,7.46,8.35),(12.10,31.30,8.51))):
    masonry(f'Station front masonry lintel {i + 1}', left, right, head, 11.09)

# Close the underside where the upper bays extend over the first-floor face.
# Do not use brick on a ceiling. This is a continuous painted mineral soffit.
soffit = bpy.data.materials['white']
for i, (left, right, outer) in enumerate(((0,11.2,-.31),(11.2,19.6,-2.66),(19.6,33.6,-1.75))):
    masonry(f'Station overhang closed soffit {i+1}', left, right, 10.92, 11.09,
            outer, .09, soffit)

# Prove the masonry remains closed immediately below the upper storey, not
# just at typical sill height. Keep the original garage and door leaves.
bpy.context.view_layer.update()
scene, dep = bpy.context.scene, bpy.context.evaluated_depsgraph_get()
for x in (1.2, 6, 8.4, 11.7, 21.5, 32.2):
    for z in (8.9, 10.5, 10.85):
        hit, _, _, _, obj, _ = scene.ray_cast(dep, Vector((x,-.35,z))*FT, Vector((0,1,0)), distance=FT)
        assert hit and obj.name.startswith('Station front masonry'), (x,z)

bpy.ops.export_scene.gltf(filepath=str(root / 'ga02-v5.glb'), export_format='GLB',
                          export_extras=True, export_texcoords=True, export_normals=True)
