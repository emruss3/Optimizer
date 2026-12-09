"""Conar v6 trial: remove the vertical shear from the upper street wall.

Build from the exact v5 release. Only the identified exterior wall host is
edited. X/Z are fixed, so aperture stations and measured heights cannot drift.
The revised wall and flashings still need a visual roof/soffit review.
"""
from hashlib import sha256
import math
import sys
from pathlib import Path

import bpy

FT = .3048
source, out = map(Path, sys.argv[sys.argv.index('--') + 1:])
if sha256(source.read_bytes()).hexdigest() != '75b7777503ae481d658dd9384ef37505f82123ed26c45b8db6c953d10cbb3f69':
    raise ValueError('Conar wall correction requires the exact v5 base mesh')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
wall = bpy.data.objects['Deep left hip wing front']
forward = wall.matrix_world.copy()
inverse = forward.inverted()

def ramp(v, low, high):
    return min(1., max(0., (v - low) / (high - low)))

def resettle_upper(x, y, z):
    # Invert the archived depth pass on the separated upper band, then apply
    # just the horizontal step. Do not continue the step as vertical shear.
    if not (24.74 <= x <= 44.76 and 15.17 <= z <= 20.82 and -2.42 <= y <= -.60):
        return y
    d = .87 * ramp(x, 24.7, 26.3)
    t = ramp(z, 13.6, 16.6)
    if y <= -.93 - d * t:
        source_y = y + d * t
    else:
        source_y = (y + d * t * 3.15 / 4.08) / (1 + d * t / 4.08)
    return source_y - d * (1 - ramp(source_y, -.93, 3.15))

def position(x, y, z):
    if 24.753 <= x <= 25.247 and 21.61 <= z <= 21.68 and -1.46 <= y <= -1.41:
        # Square off the separate porch-to-gable return against its ground datum.
        return -1.15
    if 24.98 <= x <= 44.72 and z >= 21.61 and -2.04 <= y <= -1.27:
        # Clad gable field and its aperture sides. Rear wall and return cheek
        # are separate parts. Recess remains behind the projected front rake.
        return -2.02
    return resettle_upper(x, y, z)

edited = 0
for vertex in wall.data.vertices:
    v = (forward @ vertex.co) / FT
    target = position(*v)
    if not math.isclose(target, v.y, abs_tol=.00005):
        v.y = target
        vertex.co = inverse @ (v * FT)
        edited += 1
if edited < 20:
    raise RuntimeError('Conar revision does not contain the expected front wall')
wall.data.update()
print('Conar revised wall vertices', edited)
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB',
                          export_texcoords=True, export_normals=True, export_extras=True)
