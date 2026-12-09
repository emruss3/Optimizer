"""Reimport completed GLB and check the projected awning, brick pattern and panes."""
from hashlib import sha256
from pathlib import Path
import json
import sys
import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree

FT=.3048
base,target=map(Path,sys.argv[sys.argv.index('--')+1:])
p=json.loads(target.with_suffix('.details.json').read_text())
sha=lambda t:sha256(t.read_bytes()).hexdigest()
assert sha(target)==p['modelSha256'] and sha(base)==p['baseSha256']

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return {o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}

def pos(o):
    return [o.matrix_world@v.co/FT for v in o.data.vertices]

old={n:pos(o) for n,o in load(base).items() if n not in p['removed']}
objects=load(target)
assert set(old)<=set(objects)
assert not set(p['removed'])&set(objects)
for n,points in old.items():
    after=pos(objects[n])
    for q,r in ((points,after),(after,points)):
        tree=KDTree(len(r))
        for i,v in enumerate(r):tree.insert(v,i)
        tree.balance()
        assert max(tree.find(v)[2] for v in q)<.0002,(n,'prior geometry moved')

def edge(obj,a,b):
    vs=pos(obj); a,b=Vector(a),Vector(b)
    def match(x,y):return (a-x).length<.001 and (b-y).length<.001
    return any(match(vs[i],vs[j]) or match(vs[j],vs[i]) for i,j in (e.vertices for e in obj.data.edges))

for a,b,v,w in p['awningJoins']:
    assert edge(objects[a],v,w) and edge(objects[b],v,w),(a,b,'open roof or fascia seam')

scene=bpy.context.scene; deps=bpy.context.evaluated_depsgraph_get()
def cast(pos,dir,d):
    ok,loc,_,_,o,_=scene.ray_cast(deps,Vector(pos)*FT,Vector(dir),distance=d*FT)
    return o.name if ok else None
for name,x,y,z in p['brickSeats']:
    assert cast((x,y-.45,z),(0,1,0),.50)==name,name
for x in (48.75,53.35,57.96):
    assert cast((x,.48,14),(0,0,-1),4)=='Awning front slate',x
if p.get('portico'):
    a,b,c,d,z=p['portico']['landing']
    for x in (a+1.5,(a+c)/2,c-1.5):
        for y in (b+.08,(b+d)/2,d-.13):
            assert cast((x,y,2),(0,0,-1),2)=='Portico full-depth landing',(x,y)
            assert cast((x,y,2),(0,0,1),10) in ('Awning continuous soffit','Harpeth entry paneled soffit'),(x,y)
    x=(a+c)/2
    for i,(a,b,_) in enumerate(p['portico']['treads'],1):
        assert cast((x,(a+b)/2,2),(0,0,-1),2)==f'Portico approach tread {i}'
    for side in ('West','East'):
        assert all('Portico '+side+' masonry '+part in objects for part in ('front jamb','rear jamb','sill','head'))
for n,(x,y,z) in json.loads(base.with_suffix('.joinery.json').read_text())['paneProbes'].items():
    assert cast((x,y-1.8,z),(0,1,0),2.25)==n,n
report={'modelSha256':p['modelSha256'],'fullDepthPortico':bool(p.get('portico')),'awningJoinsPassed':len(p['awningJoins']),
        'brickInsertsVisible':len(p['brickSeats']),'unchangedMeshCount':len(old),
        'sashCounts':p['joinery']['sashCounts'],'windowPaneCounts':p['joinery']['visibleWindowPanes'],
        'matchingPlanOpeningStations':p['joinery']['matchingPlanOpeningStations']}
target.with_suffix('.audit.json').write_text(json.dumps(report,indent=2)+'\n')
print('FACADE CHECKED',report)
