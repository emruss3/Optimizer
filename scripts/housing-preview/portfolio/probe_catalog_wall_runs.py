"""Probe each current exterior wall run against real triangles at two low heights.

This corroborates the run datum, not the whole wall or thickness. Finish build-up,
legacy wall offsets, and projecting trim can trigger a manual review. Garages and
other scheduled apertures are skipped for the wall probes and tested separately.
"""
from hashlib import sha256
import json
from pathlib import Path
import sys
import bpy
from mathutils import Vector

plans, models, target, *receipt = map(Path, sys.argv[sys.argv.index('--') + 1:])
FT = .3048


def wall_check(scene, dep, run, apertures):
    sign = 1 if run['side'] in ('front', 'left') else -1
    depth = 1 if run['axis'] == 'x' else 0
    normal = Vector((0, sign, 0) if depth == 1 else (sign, 0, 0))
    applicable = [a for a in apertures if not a.get('accessory') and a['i'] == run['i']
                  and a.get('axis', 'x') == run['axis'] and a['side'] == run['side']
                  and abs(a['y'] - run['at']) < .08]
    offsets = []
    # Sample every wall-only interval, including narrow piers around wide
    # apertures that uniform sampling can skip entirely.
    lo, hi = run['start'], run['end']
    cuts = sorted({lo, hi, *(max(lo, min(hi, a['x1'] - .14)) for a in applicable),
                   *(max(lo, min(hi, a['x2'] + .14)) for a in applicable)})
    spans = [(a, b) for a, b in zip(cuts, cuts[1:]) if b - a >= .25 and
             not any(w['x1'] - .14 < (a + b) / 2 < w['x2'] + .14 for w in applicable)]
    locations = [(a + (b - a) * (j + .5) / count)
                 for a, b in spans for count in [max(1, round((b-a) / 2))] for j in range(count)]
    for q in locations:
        for band in (.13, .21):
            h = run['z'] + band * run['height']
            start = [q, q, h]
            start[depth] = run['at'] - .67 * sign
            found, p, *_ = scene.ray_cast(dep, Vector(start) * FT, normal, distance=1.42 * FT)
            offsets.append(round((p[depth] / FT - run['at']) * sign, 2) if found else None)
    confirmed = sum(value is not None and abs(value) <= .75 for value in offsets)
    return {**run, 'supported': confirmed, 'samples': len(offsets), 'offsetsFt': offsets,
            'status': ('not-sampled' if not offsets else 'review' if confirmed < .8 * len(offsets) else 'supported')}


results = []
for plan in json.loads(plans.read_text()):
    model = models / f'{plan["slug"]}-v{plan["revision"]}.glb'
    if sha256(model.read_bytes()).hexdigest() != plan['sha256']:
        raise ValueError(f'Unexpected model checksum for {model}')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(model))
    bpy.context.view_layer.update()
    scene, dep = bpy.context.scene, bpy.context.evaluated_depsgraph_get()
    checks = [wall_check(scene, dep, run, plan['openings']) for run in plan['wallRuns']]
    results.append({'name': plan['name'], 'slug': plan['slug'], 'revision': plan['revision'],
                    'modelSha256': plan['sha256'], 'runs': checks})
    print(plan['slug'], sum(c['status'] == 'supported' for c in checks), 'of', len(checks), 'runs supported')
target.write_text(json.dumps(results, indent=2) + '\n')

if receipt:
    receipts = {}
    for record in results:
        runs = record['runs']
        counts = {key: sum(r['status'] == status for r in runs) for key, status in
                  (('supported', 'supported'), ('review', 'review'), ('notSampled', 'not-sampled'))}
        receipts[f'{record["slug"]}-v{record["revision"]}'] = {
            'sha256': record['modelSha256'], 'runCount': len(runs), **counts,
        }
    receipt[0].write_text(json.dumps(receipts, indent=2) + '\n')
