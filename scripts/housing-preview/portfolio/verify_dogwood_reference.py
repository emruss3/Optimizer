"""Verify the exported Dogwood candidate against the reviewed reference and base."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sys
import struct

import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree

FT=.3048
base,plan,original,model=map(Path,sys.argv[sys.argv.index('--')+1:])
p=json.loads(model.with_suffix('.reference.json').read_text())
sha=lambda f:sha256(f.read_bytes()).hexdigest()
assert (sha(base),sha(plan),sha(original),sha(model))==tuple(p[k] for k in ('baseSha256','planSha256','referenceSha256','meshSha256'))

def load(f):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(f))
    return {o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}

def verts(o):return [o.matrix_world@v.co/FT for v in o.data.vertices]
original_nodes={n:verts(o) for n,o in load(base).items() if n not in p['touched']}
nodes=load(model)
for n,coords in original_nodes.items():
    cloud=verts(nodes[n])
    for left,right in ((coords,cloud),(cloud,coords)):
        t=KDTree(len(right))
        for i,v in enumerate(right):t.insert(v,i)
        t.balance()
        assert max(t.find(v)[2] for v in left)<.0002,(n,'unchanged geometry')

scene=bpy.context.scene;deps=bpy.context.evaluated_depsgraph_get()
def ray(q,d,l):
    hit,loc,_,_,ob,_=scene.ray_cast(deps,Vector(q)*FT,Vector(d),distance=l*FT)
    return (ob.name,loc/FT) if hit else (None,None)
# Check exported dielectric settings, not just the Blender material name.
data=model.read_bytes()
chunk,=struct.unpack_from('<I',data,12)
gltf=json.loads(data[20:20+chunk])
clear=next(m for m in gltf['materials'] if m['name']=='Dogwood clear low-iron glazing')
assert clear['extensions']['KHR_materials_transmission']['transmissionFactor']>.9
assert abs(clear['extensions']['KHR_materials_ior']['ior']-1.46)<.001
assert clear.get('pbrMetallicRoughness',{}).get('metallicFactor',1)==0
names=set(p['paneProbes'])
assert {n for n in nodes if n.startswith('Scheduled window pane ')}==names
checked={}
for n,(x,y,z) in p['paneProbes'].items():
    a,pos=ray((x,y-1.0,z),(0,1,0),1.55)
    assert a==n and abs(pos.y-y)<.002,(n,a,pos)
    checked[n]=a

def edge(o,a,b):
    ps=verts(o);a,b=Vector(a),Vector(b)
    line=b-a
    if line.length<.0001:return True
    matches=[]
    for e in o.data.edges:
        u,v=(ps[i] for i in e.vertices)
        l,r=((q-a).dot(line)/line.length_squared for q in (u,v))
        if (u-a-line*l).length<.001 and (v-a-line*r).length<.001:
            matches.append((min(l,r),max(l,r)))
    covered=0.
    for l,r in sorted(matches):
        if l<=covered+.001/line.length:covered=max(covered,r)
    return covered>=1-.001/line.length
for a,b,r,s in p['joins']:
    assert edge(nodes[a],r,s) and edge(nodes[b],r,s),(a,b)
for x in (16.4,17.15,17.9):
    for y in (-3.8,-2.0,.7):
        h,_=ray((x,y,2),(0,0,1),13)
        assert h and h.startswith(('Entry gable roof slope','Entry stone arch web')),(x,y,h)
for x in (15.55,17.15,18.7):
    h,_=ray((x,-5,4.7),(0,1,0),8)
    assert h=='Plan aperture 00 01 entry panel' or (h and h.startswith('Walnut entry raised panel')),(x,h)
for x in (26.85,38.1):
    h,_=ray((x,-2,4),(0,1,0),3)
    assert h and 'garage' in h.lower(),(x,h)
floors=json.loads(plan.read_text())['floors']
window_by_id={r['id']:r for r in p['windows']}
def center(row):return sum(row['boundsFt'][:2])/2
def plan_center(row):return (row['x1']+row['x2'])/2
left=center(window_by_id['left-upper'])
right=center(window_by_id['garage-upper'])
mid=center(window_by_id['center-upper'])
for row in p['windows']:
    x,X,y,z,Z=row['boundsFt']
    opening=floors[row['level']]['openings'][row['openingIndex']]
    assert [x,X,y]==[opening[k] for k in ('x1','x2','y')]
    window_meshes=[nodes[n] for n in checked if n.split()[3]==row['id']]
    assert all(o['catalogOpeningId']==f"L{row['level']+1}-opening-{row['openingIndex']+1}" for o in window_meshes)
banks=[plan_center(r) for r in floors[0]['openings'] if r['kind']=='garage']
alignment={
    'leftUpperToLowerStudyCenterFt':round(left-center(window_by_id['study']),3),
    'leftUpperToGableRidgeFt':round(left-p['gableRakes'][0]['outer'][1][0],3),
    'centerUpperToEntryRoofPeakFt':round(mid-p['portal']['center'],3),
    'centerWindowAboveEntryRoofPeakFt':round(window_by_id['center-upper']['boundsFt'][3]-p['portal']['peakZ'],3),
    'garageUpperToGaragePairCenterFt':round(right-sum(banks)/2,3),
    'garageUpperToRightGableRidgeFt':round(right-p['gableRakes'][1]['outer'][1][0],3),
    'garageUpperToLeftDoorCenterFt':round(right-banks[0],3),
    'garageUpperToRightDoorCenterFt':round(right-banks[1],3),
}
assert abs(alignment['garageUpperToRightGableRidgeFt'])<.001
assert abs(alignment['garageUpperToGaragePairCenterFt'])<.1
sash_counts={}
for row in p['windows']:
    label=row['id']
    record=p['sashRecord'][label]
    sash_counts[label]=len(record)
    assert len(record)==row['doubleHungUnits']*2
    for sash,panes in record.items():
        assert len(panes)==4 and len(set(panes))==4 and all(nodes[n]['sashId']==sash for n in panes)
        for part in ('left stile','right stile','bottom rail','top rail'):
            assert f'{label} window {sash} {part}' in nodes
depths={}
for row in p['windows']:
    key=row['id'];x,X,y,z,Z=row['boundsFt']
    span=(X-x)/2
    candidates=[(n,xyz) for n,xyz in p['paneProbes'].items()
                if n.split()[3]==key and abs(xyz[0]-(x+X)/2)<span*.62]
    for n,(px,py,pz) in candidates:
        b,loc=ray((px,py+.082,pz),(0,1,0),4)
        if b and b.startswith('Window dressing '+key+' interior depth'):
            depths[key]=round(loc.y-py,3)
            break
    assert depths.get(key,0)>2.6,(key,'depth behind glass')
    assert all(f'Window dressing {key} {side} linen' in nodes for side in ('left','right'))
for label,x,y,d,z in p['cornerProbes']:
    f,_=ray((x+d*.14,y-.21,z),(0,1,0),.35)
    s,_=ray((x-d*.21,y+.14,z),(d,0,0),.35)
    assert f and s and f==s and f.startswith('Bonded brick corner '+label),(label,f,s)
for x,y,z,material in ((2,-3.2,17,'Warm sand wire-cut brick'),
                        (11.7,-3.2,17,'Warm sand wire-cut brick'),
                        (13.8,1.55,17,'Cream coursed limestone'),
                        (20.75,1.55,17,'Cream coursed limestone'),
                        (42,-.6,17,'Warm sand wire-cut brick'),
                        (6.5,-3.7,23,'Warm sand wire-cut brick'),
                        (30,-.89,23,'Warm sand wire-cut brick')):
    obj,_=ray((x,y,z),(0,1,0),1.0)
    assert obj and nodes[obj].data.materials[0].name==material,(x,y,z,obj,material)
peak=p['setbackPeak']
for x in (peak['ridgeX']-.38,peak['ridgeX']+.38):
    for y in (2.05,4.15,7.5):
        h,z=ray((x,y,40),(0,0,-1),22)
        expected=peak['peakZ']-abs(x-peak['ridgeX'])*peak['pitch']-(y-peak['frontY'])*peak['fallPerFt']
        assert h and h.startswith('Setback peak ') and abs(z.z-expected)<.003,(x,y,h,z)
h,_=ray((peak['ridgeX'],0,29.40),(0,1,0),3)
assert h and h.startswith('Setback peak vent'),h
trusses={n for n in nodes if ' timber ' in n}
assert len(trusses)==8
s=Counter(n.split()[3] for n in checked)
assert s=={'study':16,'left-upper':8,'center-upper':16,'garage-upper':16}
out={'modelSha256':sha(model),'frontWindowOpenings':len(s),'frontPaneCount':sum(s.values()),
     'panesByWindow':dict(s),'windowAlignmentFt':alignment,'setbackPeakRays':6,'sashesByWindow':sash_counts,'visibleInteriorDepthFt':depths,'glazingTransmission':clear['extensions']['KHR_materials_transmission']['transmissionFactor'],'verifiedBondedBrickCorners':len(p['cornerProbes']),'verifiedCladdingStations':7,'verifiedRoofJoints':len(p['joins']),'trimMembers':len(trusses),
     'entryCoverageSamples':9,'untouchedNodeCount':len(original_nodes)}
model.with_suffix('.audit.json').write_text(json.dumps(out,indent=2)+'\n')
print('DOGWOOD CHECKED',out)
