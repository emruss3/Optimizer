"""Check names, visible pane centers, plan aperture stations and unchanged geometry after export."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import json
import sys
import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_street_joinery import FT, LEAF, PANE, SIDE, pane_bounds, plan_check

profile_path,plan_path,base,asset=map(Path,sys.argv[sys.argv.index('--')+1:])
profile=json.loads(profile_path.read_text())
plan=json.loads(plan_path.read_text())
receipt=json.loads(asset.with_suffix('.joinery.json').read_text())
sha=lambda p:sha256(p.read_bytes()).hexdigest()
assert sha(asset)==receipt['meshSha256'] and sha(base)==receipt['sourceSha256']
plan_check(profile,plan)

def load(p):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(p))
    return {o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}

def positions(o):
    return [o.matrix_world@v.co/FT for v in o.data.vertices]

def cloud(points):
    tree=KDTree(len(points))
    for i,p in enumerate(points):tree.insert(p,i)
    tree.balance()
    return tree

changed={profile['glassMesh'],profile['frameMesh']}
baseline=load(base)
trim_prefixes=tuple(r['trimPrefix'] for r in profile.get('blankPanels',[]))
old={n:positions(o) for n,o in baseline.items() if n not in changed and not n.startswith(trim_prefixes)}
objects=load(asset)
assert not set(old)-set(objects)
for n,ps in old.items():
    qs=positions(objects[n])
    for a,b in [(ps,qs),(qs,ps)]:
        kd=cloud(b)
        assert max(kd.find(p)[2] for p in a)<.0002,(n,'changed non-joinery geometry')
expected={name:row['id'] for row in profile['windows'] for name,_ in pane_bounds(row)}
sidelights={SIDE+'west',SIDE+'east'}
assert {n for n in objects if n.startswith(PANE)}==set(expected)
assert set(receipt['paneProbes'])==set(expected)|sidelights
scene=bpy.context.scene
deps=bpy.context.evaluated_depsgraph_get()
def hit(x,y,z,reach=2.25):
    ok,p,_,_,o,_=scene.ray_cast(deps,Vector((x,y,z))*FT,Vector((0,1,0)),distance=reach*FT)
    return (o.name,p.y/FT) if ok else (None,None)
for n,(x,y,z) in receipt['paneProbes'].items():
    got,depth=hit(x,y-1.8,z)
    assert got==n and abs(depth-y)<.002,(n,got,depth)
    p=positions(objects[n])
    mn,mx=[[minmax(v[i] for v in p) for i in range(3)] for minmax in (min,max)]
    assert all(a<b for a,b in zip(mn,mx)),(n,mn,mx)
for row in profile['windows']:
    x,X,y,z,Z=row['boundsFt']
    sections=row.get('sashColumns',[row['columns']])
    for i in range(1,len(sections)):
        j=sum(sections[:i])
        name,_=hit(x+(X-x)*j/row['columns'],y-1.65,(z+Z)/2)
        assert name==f"Scheduled sash divider {row['id']} {j}",(row['id'],name)
# No old glazing in any scheduled pane rectangle, including behind the new glass.
# Keep undisclosed side/rear apertures outside this test.
glazing=objects[profile['glassMesh']]
panel_bounds=[r['legacyBoundsFt'] for r in profile.get('blankPanels',[])]
for x,X,y,z,Z in [*[r['boundsFt'] for r in [*profile['windows'],profile['entry']]],*panel_bounds]:
    exists=any(all(x-.005<=q.x<=X+.005 and y+.027<=q.y<=y+.095 and
                       z-.005<=q.z<=Z+.005 for q in [glazing.matrix_world@glazing.data.vertices[i].co/FT for i in face.vertices])
               for face in glazing.data.polygons)
    assert not exists, ('glazing overlapped',row['id'])
for row in profile.get('blankPanels',[]):
    a,b,y,z,Z=row['legacyBoundsFt']
    patch=objects['Restored masonry '+row['id']]
    assert 'brick' in patch.data.materials[0].name
    inv=patch.matrix_world.inverted()
    samples=0
    for tx in (.15,.5,.85):
        for tz in (.12,.32,.52,.72,.88):
            x,Zq=a+(b-a)*tx,z+(Z-z)*tz
            p=Vector((x,4.16,Zq))*FT
            ok,loc,_,_=patch.ray_cast(inv@p,(inv.to_3x3()@Vector((0,1,0))).normalized())
            assert ok and abs((patch.matrix_world@loc).y/FT-row['faceY'])<.002
            name,_=hit(x,3.5,Zq,1.2)
            assert name and 'glazing' not in name.lower() and not name.startswith(PANE),(row['id'],name)
            samples+=name==patch.name
    assert samples>0,(row['id'],'no externally exposed masonry found')
x,X,y,z,Z=profile['entry']['boundsFt']
for a,b in ((.44,.2),(.54,.54),(.52,.86)):
    name,_=hit(x+(X-x)*a,y-1.8,z+(Z-z)*b)
    assert name==LEAF,(x,y,name)
out={'meshSha256':sha(asset),'sourceSha256':sha(base),'planSha256':sha(plan_path),
     'scheduledOpenings':len(profile['windows']),
     'sashCounts':{row['id']:len(row.get('sashColumns',[row['columns']])) for row in profile['windows']},
     'visibleWindowPanes':dict(Counter(expected.values())),
     'visibleEntrySidelights':len(sidelights),'unchangedMeshCount':len(old),
     'unplannedClerestoriesRemoved':len(panel_bounds),'matchingPlanOpeningStations':len(profile['windows'])+1,'unresolved':profile['exceptions']}
asset.with_suffix('.joinery-audit.json').write_text(json.dumps(out,indent=2)+'\n')
print('JOINERY CHECKED',out)
