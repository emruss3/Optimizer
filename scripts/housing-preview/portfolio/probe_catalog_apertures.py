"""Probe deployed-build GLBs at the authored door/window coordinates.

Run exportApertureReview.ts first. The probe looks through the actual exterior
triangles: it does not infer a pass from a plan note, roof slope or asset name.
Older models have no audited sill/head heights, so a point hit is only
supporting evidence. No hit means manual review, not proof of a missing opening.
"""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import bpy
from mathutils import Vector

schedule, models, output, *receipt = map(Path,sys.argv[sys.argv.index('--')+1:])
FT=.3048
glass=re.compile(r'glas[sz]|glaz|transluc|sky.interior return|tempered|vision',re.I)
pedestrian=re.compile(r'entry|front door|pedestrian|garden door|mudroom|french door|slider|door leaf|[os]ak.*panel',re.I)
sectional=re.compile(r'garag.*(door|panel|sectional)|sectional|coach.?door|overhead door|garage infill|front garage face',re.I)
disallowed=re.compile(r'jamb|threshold|canopy|sconce|chandelier|stoop|rough|lintel|[b]rick|hood|trim|garage header|return|drip',re.I)

def qualifies(kind,node,material,motion):
    if disallowed.search(node) and not glass.search(material): return False
    desc=node+' '+material
    if kind=='garage': return bool(sectional.search(desc))
    if kind=='window' or motion=='slide': return bool(glass.search(desc))
    return bool(pedestrian.search(desc) or glass.search(desc))

def sample(opening):
    dep=bpy.context.evaluated_depsgraph_get()
    scene=bpy.context.scene
    axis=opening.get('axis','x')
    inward=1 if opening['side'] in ('front','left') else -1
    depth_axis=(0,1,0) if axis=='x' else (1,0,0)
    normal=Vector(depth_axis)*inward
    at=opening['y']
    hits=[]
    for across in [.13,.24,.37,.50,.63,.76,.87]:
        q=opening['x1']+across*(opening['x2']-opening['x1'])
        first=None
        for a in ([.42,.55,.68] if opening['kind']=='garage' else [.28,.34,.40,.46,.52,.58,.64,.70,.76,.82,.89]):
            z=opening['z']+opening['height']*a
            start=(q,at-2.75*inward,z) if axis=='x' else (at-2.75*inward,q,z)
            hit,point,_,idx,obj,_=scene.ray_cast(dep,Vector(start)*FT,normal,distance=4.60*FT)
            if not hit: continue
            name=obj.name
            mat=''
            poly=obj.data.polygons[idx] if 0<=idx<len(obj.data.polygons) else None
            if poly and poly.material_index<len(obj.material_slots) and obj.material_slots[poly.material_index].material:
                mat=obj.material_slots[poly.material_index].material.name
            if first is None: first={'node':name,'material':mat}
            if qualifies(opening['kind'],name,mat,opening.get('motion')):
                hits.append({'name':name,'material':mat,'offsetFt':round(point[1 if axis=='x' else 0]/FT-at,2)})
                break
        else:
            hits.append({'firstObstruction':first} if first else {})
    n=sum(1 for x in hits if 'name' in x)
    return {**opening,'probe':('seen' if n>=2 else 'partial' if n else 'review'),'hits':hits}

results=[]
for item in json.loads(schedule.read_text()):
    file=models/f'{item["slug"]}-v{item["revision"]}.glb'
    if sha256(file.read_bytes()).hexdigest()!=item['sha256']:
        raise ValueError('Wrong revision for '+item['slug'])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(file))
    bpy.context.view_layer.update()
    found=[sample(a) for a in item['openings']]
    counts={key:sum(1 for o in found if o['probe']==key) for key in ('seen','partial','review')}
    print(item['slug'],item['revision'],counts,flush=True)
    results.append({**item,'openings':found,'counts':counts})
output.write_text(json.dumps(results,indent=2)+'\n')

if receipt:
    summary={f'{r["slug"]}-v{r["revision"]}':{
        'sha256':r['sha256'],'storyCount':r['storyCount'],'openingCount':r['openingCount'],**r['counts']
    } for r in results}
    receipt[0].write_text(json.dumps(summary,indent=2)+'\n')
