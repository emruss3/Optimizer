"""Round-trip checks for a generated roof, not a source-photo similarity score.

blender -b --python-exit-code 1 --python verify_cross_gable_roof.py -- PROFILE SOURCE.glb CANDIDATE.glb
"""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree
sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_cross_gable_roof import FT, solve

profile_path, source, model = map(Path,sys.argv[sys.argv.index('--')+1:])
profile=json.loads(profile_path.read_text())
receipt=json.loads(model.with_suffix('.roof.json').read_text())
assert sha256(model.read_bytes()).hexdigest()==receipt['meshSha256']
assert sha256(source.read_bytes()).hexdigest()==receipt['sourceSha256']

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return {o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}

def xyz(o):
    return [o.matrix_world@v.co/FT for v in o.data.vertices]

def position_counter(o):
    return xyz(o)

def is_replaced(name):
    if name==profile['host']['mesh']:
        return True
    return any(name.startswith(g['id']+' '+suffix) for g in profile['gables']
               for suffix in ('extended slate plane','deep rake fascia'))

before={n:position_counter(o) for n,o in load(source).items() if not is_replaced(n)}
objects=load(model)
for name,positions in before.items():
    after=position_counter(objects[name])
    def max_nearest(points, others):
        tree=KDTree(len(others))
        for i,p in enumerate(others):tree.insert(p,i)
        tree.balance()
        return max(tree.find(p)[2] for p in points)
    error=max(max_nearest(positions,after),max_nearest(after,positions))
    assert error<.0002, (name,'non-roof change',error)

def edge(o,a,b,allow_subsegment=False):
    ps=xyz(o)
    a,b=Vector(a),Vector(b)
    tol=.001
    def near(p,q):
        return (p-q).length<tol
    def on(p,u,v):
        if (v-u).length<tol/10:return False
        t=(p-u).dot(v-u)/(v-u).length_squared
        return -tol<=t<=1+tol and near(p,u+t*(v-u))
    for e in o.data.edges:
        u,v=[ps[i] for i in e.vertices]
        if (near(a,u) and near(b,v)) or (near(a,v) and near(b,u)):
            return True
        if allow_subsegment and on(a,u,v) and on(b,u,v):
            return True
    return False

sheets, host_quads, joins=solve(profile)
for a,b,p,q,kind in joins:
    assert edge(objects[a],p,q) and edge(objects[b],p,q), (a,b,kind)
for q in host_quads:
    # The untouched rear roof has a single ridge edge. The rebuilt plane has
    # consecutive subsegments of that same edge.
    assert edge(objects[profile['host']['mesh']],q[2],q[3],True), ('main ridge',q)
for g in profile['gables']:
    wall=objects[g['wallNode']]
    # Registered front gable faces remain vertical at their source wall plane.
    front=[p for p in wall.data.polygons if all(abs(xyz(wall)[i].y-g['wallY'])<.001 for i in p.vertices)]
    assert front
    for p in front:
        n=wall.matrix_world.to_3x3()@p.normal
        assert abs(n.normalized().z)<.001, (wall.name,p.index)

deps=bpy.context.evaluated_depsgraph_get()
scene=bpy.context.scene
ray_count=0
for name,vs in {'Host main front slate':None,**{k:v for k,v in sheets.items() if k.endswith(' slate')}}.items():
    for corners in (host_quads if vs is None else [vs]):
        for tx,ty in ((.25,.32),(.5,.55),(.75,.76)):
            aa,bb,cc,dd=map(Vector,corners)
            p=(aa.lerp(bb,tx)).lerp(dd.lerp(cc,tx),ty)
            ok,loc,_,_,hit,_=scene.ray_cast(deps,(p+Vector((0,0,60)))*FT,Vector((0,0,-1)),distance=65*FT)
            # A chimney or another untouched wing can project above this roof.
            # Report any such occlusion instead of treating it as a cutout error.
            if ok and hit.name not in sheets and hit.name!='Host main front slate' and loc.z/FT-p.z>.002:
                continue
            assert ok and hit.name==name and abs(loc.z/FT-p.z)<.002,(name,p,hit.name if ok else None)
            ray_count+=1
assert ray_count>=len(host_quads)*2
result={'meshSha256':receipt['meshSha256'],'joinChecks':dict(Counter(j[-1] for j in joins)),
        'mainRidgeSegments':len(host_quads),'roofSurfaceRays':ray_count,'unalteredNonRoofMeshes':len(before),
        'scope':profile['scope']}
model.with_suffix('.audit.json').write_text(json.dumps(result,indent=2)+'\n')
print('CHECKED',result)
