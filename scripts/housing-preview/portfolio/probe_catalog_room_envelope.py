"""Check headroom obstructions at interior plan points against the exact exterior GLB.

This checks modeled geometry, not code or finished-room dimensions. The
structural floor datums are recorded in the mesh where present. The remaining
homes use the exterior revision's nominal story datums for this diagnostic.
"""
from hashlib import sha256
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

plans, models, output, *receipt = map(Path, sys.argv[sys.argv.index('--')+1:])
FT = .3048
UP = Vector((0,0,1))
SAMPLE = (.18,.50,.82)

def check(room, z, scene, dg):
    l,f,r,b=room['box']
    results=[]
    for a in SAMPLE:
        for c in SAMPLE:
            x,y=l+(r-l)*a,f+(b-f)*c
            # Start above the model's registered floor, so we see the
            # underside of any roof or next floor intruding into this room.
            hit,p,_,_,obj,_=scene.ray_cast(dg,Vector((x,y,z+.25))*FT,UP,distance=48*FT)
            results.append({
                'x': round(x,2),
                'y': round(y,2),
                'clearFt':round(p.z/FT-z,2) if hit else None,
                'surface':obj.name if hit else None,
            })
    return {**room,'sampleCount':len(results),'points':results}

reports=[]
for item in json.loads(plans.read_text()):
    path=models/f'{item["slug"]}-v{item["revision"]}.glb'
    if sha256(path.read_bytes()).hexdigest()!=item['sha256']:
        raise ValueError(path)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    scene=bpy.context.scene
    bpy.context.view_layer.update()
    dg=bpy.context.evaluated_depsgraph_get()
    elevations={}
    for o in scene.objects:
        if o.type=='MESH' and o.get('areaUse')=='conditioned':
            h=max((o.matrix_world@Vector(p)).z for p in o.bound_box)/FT
            floor=int(o['floor'])
            if floor in elevations and abs(elevations[floor]-h)>.02:
                raise ValueError(f'{item["slug"]} floor {floor+1} needs separate level datums')
            elevations[floor]=h
    floors=[]
    for i,f in enumerate(item['roomFloors']):
        z=elevations.get(i,f['z'])
        rooms=[check(room,z,scene,dg) for room in f['rooms']]
        floors.append({'label':f['label'],'floorDatumFt':round(z,3),'datum':'physical-plate' if i in elevations else f['fallbackDatum'],'rooms':rooms})
    reports.append({'slug':item['slug'],'revision':item['revision'],'sha256':item['sha256'],'roomScheduleSha256':item['roomScheduleSha256'],'floors':floors})
output.write_text(json.dumps(reports,indent=2)+'\n')

if receipt:
    compact = {}
    for home in reports:
        levels = []
        for floor in home['floors']:
            flagged = []
            for room in floor['rooms']:
                lows = [p['clearFt'] for p in room['points'] if p['clearFt'] is not None and p['clearFt'] < 7]
                misses = sum(p['clearFt'] is None for p in room['points'])
                if lows or misses:
                    flagged.append({'room':room['name'],'belowDiagnosticFt':min(lows) if lows else None,
                                    'obstructions':len(lows),'noUpperSurface':misses})
            levels.append({k:v for k,v in floor.items() if k!='rooms'}|{
                'sampleCount':sum(r['sampleCount'] for r in floor['rooms']),
                'roomCount':len(floor['rooms']),
                'review':flagged,
            })
        compact[f'{home["slug"]}-v{home["revision"]}']={
            'sha256':home['sha256'], 'roomScheduleSha256':home['roomScheduleSha256'], 'floors':levels
        }
    receipt[0].write_text(json.dumps(compact,indent=2)+'\n')
