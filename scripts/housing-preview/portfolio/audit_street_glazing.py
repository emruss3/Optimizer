"""Report glass and behind-pane geometry at scheduled street window stations.

Run after probe_catalog_apertures.py. A roughly named glazing layer is not
necessarily transmissive. Sample both the actual first-hit material and the
solid surface just behind it, without treating a missed ray as a verified pane.
No image/plan-only inference about pane counts is made by this audit.
"""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import re
import sys

import bpy
from mathutils import Vector

FT = .3048
GLASS = re.compile(r'glas[sz]|glaz|transluc|tempered|vision', re.I)
BUILDING_WALL = re.compile(r'wall|cladding|siding|masonry|opaque|mask|shadow gap', re.I)
source, models, output = map(Path, sys.argv[sys.argv.index('--') + 1:])


def hit(scene, deps, origin, direction, distance):
    done, coord, _, index, obj, _ = scene.ray_cast(deps, origin, direction, distance=distance)
    if not done or index < 0:
        return None
    polygon = obj.data.polygons[index]
    index = polygon.material_index
    if index >= len(obj.material_slots):
        return None
    return coord, obj.name, obj.material_slots[index].material


def dielectric(mat):
    if not mat or not mat.use_nodes:
        return 0.0
    return max((node.inputs['Transmission Weight'].default_value for node in mat.node_tree.nodes
                if node.type == 'BSDF_PRINCIPLED'), default=0.0)


def inspect(scene, deps, opening):
    axis = opening.get('axis', 'x')
    normal = Vector((0, 1, 0) if axis == 'x' else (1, 0, 0))
    found = Counter()
    names = set()
    depths = []
    for across in (.18,.29,.38,.54,.66,.78,.84):
        q = opening['x1'] + across * (opening['x2'] - opening['x1'])
        for band in (.32,.42,.49,.57,.64,.71,.77,.82):
            z = opening['z'] + opening['height'] * band
            at = opening['y'] - 2.75
            start = Vector((q,at,z) if axis == 'x' else (at,q,z)) * FT
            first = hit(scene,deps,start,normal,4.60 * FT)
            if not first:
                continue
            point, name, mat = first
            if not GLASS.search(name+' '+(mat.name if mat else '')):
                continue
            names.add(mat.name if mat else name)
            found['glass'] += 1
            transmission = dielectric(mat)
            if transmission > .7:
                found['transmissive'] += 1

            # Walk through the two surfaces of the glazing itself before
            # asking how far behind the pane the visible solid begins.
            cursor = point
            for _ in range(8):
                later = hit(scene,deps,cursor + .002 * FT * normal,normal,4 * FT)
                if not later:
                    break
                rear, behind_name, behind_mat = later
                depth = (rear-point).length / FT
                if depth > .20 or not GLASS.search(behind_name+' '+(behind_mat.name if behind_mat else '')):
                    depths.append(round(depth,3))
                    if depth < .65 and BUILDING_WALL.search(behind_name):
                        found['nearOpaqueBacking'] += 1
                    break
                cursor = rear
    return {k:opening[k] for k in ('i','index','x1','x2','y')} | {
        'glassHits':found['glass'], 'transmissiveHits':found['transmissive'],
        'opaqueBackingHits':found['nearOpaqueBacking'], 'glassMaterials':sorted(names),
        'sampledDepthRangeFt':[min(depths),max(depths)] if depths else None,
    }


report = {}
for model in json.loads(source.read_text()):
    key = f"{model['slug']}-v{model['revision']}"
    asset = models / f'{key}.glb'
    assert sha256(asset.read_bytes()).hexdigest() == model['sha256'], key
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(asset))
    bpy.context.view_layer.update()
    scene = bpy.context.scene
    deps = bpy.context.evaluated_depsgraph_get()
    rows = [inspect(scene,deps,a) for a in model['openings'] if a['kind']=='window' and a['side']=='front']
    report[key] = {'modelSha256':model['sha256'],'streetWindows':rows}
    print(key,'scheduled street glazing',len(rows),'transmissive',sum(r['transmissiveHits']>0 for r in rows),flush=True)
output.write_text(json.dumps(report,indent=2)+'\n')
