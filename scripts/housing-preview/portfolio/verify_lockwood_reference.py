"""Independent post-export window, entry and roof-joint checks for Lockwood."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import sys
import bpy
from mathutils import Vector

FT=.3048
model=Path(sys.argv[-1])
p=json.loads(model.with_suffix('.reference.json').read_text())
assert sha256(model.read_bytes()).hexdigest()==p['sha256']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(model))
scene=bpy.context.scene
deps=bpy.context.evaluated_depsgraph_get()
objects={o.name:o for o in scene.objects if o.type=='MESH'}
assert {n for n in objects if n.startswith(('Scheduled window pane ','Scheduled door pane '))}==set(p['paneProbes'])

def ray(at,vec,length):
    ok,loc,_,_,ob,_=scene.ray_cast(deps,Vector(at)*FT,Vector(vec),distance=length*FT)
    return (ob.name,loc/FT) if ok else (None,None)

def on_edge(o,a,b):
    v=[o.matrix_world@k.co/FT for k in o.data.vertices]
    a,b=Vector(a),Vector(b)
    def match(x,y):return (x-a).length<.001 and (y-b).length<.001
    return any(match(v[i],v[j]) or match(v[j],v[i]) for i,j in (e.vertices for e in o.data.edges))

errors=[]
for name,(x,y,z) in p['paneProbes'].items():
    found,where=ray((x,y-2.18,z),(0,1,0),2.65)
    if found!=name or abs(where.y-y)>.002:
        errors.append((name,found,(x,y,z)))
for a,b,x,y in p['joins']:
    if not (on_edge(objects[a],x,y) and on_edge(objects[b],x,y)):
        errors.append(('roof join',a,b))
assert not errors,errors
for x in (43,45.06,47):
    for y in (-4.01,-2.65,-1.36):
        found,_=ray((x,y,2),(0,0,1),9)
        assert found=='Lockwood entry full soffit',(x,y,found)
for feature in ('Lockwood entry west masonry return','Lockwood entry east masonry return','Lockwood above-entry railing course 0'):
    assert objects[feature].type=='MESH'
s=Counter(name.split()[3] for name in p['paneProbes'] if name.startswith('Scheduled window pane '))
r={'sha256':p['sha256'],'referenceStreetWindows':len(s),'panesPerWindow':dict(s),'windowPanes':sum(s.values()),
   'doorPanes':sum(n.startswith('Scheduled door pane ') for n in p['paneProbes']),
   'roofAndCanopyJoins':len(p['joins']),'checkedCoveredEntrySamples':9}
model.with_suffix('.audit.json').write_text(json.dumps(r,indent=2)+'\n')
print('LOCKWOOD CHECKED',r)
