"""Reimport outputs and check actual geometric openings, panes and trim."""
import json
from collections import Counter
from pathlib import Path
import sys
from xml.etree import ElementTree as ET

import bpy
from mathutils import Vector
from mathutils.geometry import intersect_point_line
import math

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from wall_join import miter_slopes,unit,outward
sys.path.insert(0,str(HERE.parent/'gladeview-source'))
from verify_ifc import check

out=Path(sys.argv[sys.argv.index('--')+1])
d=json.loads((out/'geometry.json').read_text())
roof=json.loads((out/'roof-interfaces.json').read_text())
ifc=check(out/'model.ifc',d,roof)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(out/'model.glb'))
meshes={ob.name:[ob.matrix_world@v.co/.3048 for v in ob.data.vertices] for ob in bpy.context.scene.objects if ob.type=='MESH'}
sheets=[{e.get('data-opening'):e for e in ET.parse(out/f'{f["id"]}-plan.svg').iter() if e.get('data-opening')}
        for f in d['levels']]
registered=[]
for k,level in enumerate(d['levels']):
    verts=meshes[f'L{k}:slab']
    bounds=[]; deltas=[]
    for axis in (0,1):
        u=[float(p[axis]) for p in verts]
        v=[float(p[axis]) for p in level['outlineFt']]
        bounds.append([min(u),max(u)])
        deltas.extend([abs(f(u)-f(v)) for f in (min,max)])
    slab_top=max(float(p.z) for p in verts)
    slab_bottom=min(float(p.z) for p in verts)
    deltas.extend((abs(slab_top-level['baseFt']),abs(slab_top-slab_bottom-d['slabFt'])))
    assert max(deltas)<.002, f'Level slab registration differs: {level["id"]}'
    registered.append({'level':level['id'],
        'outsideWidthFt':round(bounds[0][1]-bounds[0][0],3),
        'outsideDepthFt':round(bounds[1][1]-bounds[1][0],3),
        'maxModelToTraceDeviationFt':round(max(deltas),6),
        'grossTraceOutlineSf':round(level['grossStudySf'],1)})
checked=0
panes=0
centers=[]
for w in d['elevations']:
    start=Vector((*w['a'],0))
    u=(Vector((*w['b'],0))-start).normalized()
    L=w['lengthFt']
    for o in w['openings']:
        oid=o['id']; s=o['offsetFt']; t=s+o['widthFt']
        z=w['bottomFt']+o['sillFt']; Z=z+o['heightFt']
        el=sheets[w['story']][oid]
        for i,k in enumerate((s,t),1):
            p=start+u*k
            assert abs(p.x-float(el.get(f'x{i}')))<.00002 and abs(p.y+float(el.get(f'y{i}')))<.00002
        walls=[vertices for name,vertices in meshes.items() if name.startswith(f'L{w["story"]}:wall:{w["wall"]}:')]
        assert walls
        for v in walls:
            a,b=min((p-start).dot(u) for p in v),max((p-start).dot(u) for p in v)
            low,high=min(p.z for p in v),max(p.z for p in v)
            assert min(b,t)-max(a,s)<.001 or min(high,Z)-max(low,z)<.001, f'Wall intrudes into {oid}'
            cross=Vector((-u.y,u.x,0))
            assert abs(max((p-start).dot(cross) for p in v)-min((p-start).dot(cross) for p in v)-d['wallFt'])<.001
        assert any(name.startswith(oid+':casing') for name in meshes)
        if o['kind']=='window':
            lights=[v for name,v in meshes.items() if name.startswith(oid+':lite:')]
            assert len(lights)==o['cols']*o['rows'], oid
            for light in lights:
                assert all(s-.001 <= (p-start).dot(u) <= t+.001 and z-.001 <= p.z <= Z+.001 for p in light), oid
            balance=abs((min((p-start).dot(u) for v in lights for p in v)
                         +max((p-start).dot(u) for v in lights for p in v)-s-t)/2)
            assert balance<.003, (oid,balance)
            centers.append(balance)
            panes+=len(lights)
        checked+=1
assert checked==sum(map(len,sheets))==ifc['hostedOpenings']
def on_roof_edge(name,p):
    obj=bpy.data.objects[name]
    vv=meshes[name]
    for edge in obj.data.edges:
        a,b=(vv[i] for i in edge.vertices)
        if (b-a).length<1e-7:
            continue
        q,t=intersect_point_line(p,a,b)
        if -.001<=t<=1.001 and (p-q).length<.002:
            return True
    return False

for interface in roof:
    for pt in interface['edge']:
        p=Vector(pt)
        assert on_roof_edge(interface['roof'],p)
        # Fascia ends straddle each eave point. Soffit starts immediately below.
        assert min((v-p).length for v in meshes[interface['fascia']])<.08
        p.z-=.22
        assert min((v-p).length for v in meshes[interface['soffit']])<.002
    aa,bb=interface['bearing']
    for pt in (aa,bb):
        p=Vector(pt);p.z-=.22
        assert min((v-p).length for v in meshes[interface['soffit']])<.002
        assert min((v-p).length for v in meshes[interface['wall']])<.10
    assert set(('roof','fascia','soffit','wall')) <= interface.keys()
# GLB splits normals and materials at hard corners. Weld by measured
# world positions before checking the roof shell topology.
roof_shells=set(d['requiredRoofNames'])
for name in sorted(roof_shells):
    ob=bpy.data.objects[name]
    points=[tuple(round(float(v),4) for v in p) for p in meshes[name]]
    incidences=Counter()
    for polygon in ob.data.polygons:
        ids=tuple(polygon.vertices)
        for a,b in zip(ids,ids[1:]+ids[:1]):
            if points[a] != points[b]:
                incidences[tuple(sorted((points[a],points[b])))]+=1
    assert incidences and all(n==2 for n in incidences.values()), f'Open or doubled roof shell: {name}'
joins=json.loads((out/'roof-coordination.json').read_text())
verified_valleys=0
for valley in joins.get('builtValleys',[]):
    P,Q=map(Vector,valley['lineFt'])
    for name in valley['roofPair']:
        for t in (0,.25,.5,.75,1):
            assert on_roof_edge(name,P.lerp(Q,t)), ('unjoined valley',name,t)
    for wing in valley['flashing']:
        for p in (P,Q):
            assert min((v-(p+Vector((0,0,.009)))).length for v in meshes[wing])<.002
    verified_valleys+=1
bearings=0
for interface in roof:
    if interface.get('planWall') is None:
        continue
    w=next(w for w in d['elevations'] if (w['story'],w['wall'])==tuple(interface['planWall']))
    a,b=map(lambda v:Vector((*v,0)),(w['a'],w['b']))
    u=(b-a).normalized()
    for pos in interface['bearing']:
        p=Vector((pos[0],pos[1],0))
        assert (p-a).cross(u).length<.002
        assert -.002<=(p-a).dot(u)<=(b-a).length+.002
        z=interface['wallTopFt']
        assert min((v-Vector((p.x,p.y,z))).length for v in meshes[interface['wall']])<.002
    bearings+=1
mitered=0
if d.get('miterWallCorners'):
    def nearest(pts,x,y):
        return min(math.hypot(v.x-x,v.y-y) for v in pts)
    for i,level in enumerate(d['levels']):
        ring=level['outlineFt']
        cw=sum(x*Y-y*X for (x,y),(X,Y) in zip(ring,ring[1:]+ring[:1]))<0
        for k,(x,y) in enumerate(ring):
            p=(k-1)%len(ring)
            u=unit(ring[k],ring[(k+1)%len(ring)]); n=outward(u,cw)
            inside=[]
            for face in (p,k):
                pts=[v for key,vv in meshes.items() if key.startswith(f'L{i}:wall:{face}:') for v in vv]
                assert nearest(pts,x,y)<.001
                depth=-d['wallFt']
                t=miter_slopes(ring,k)[0]*depth
                assert nearest(pts,x+n[0]*depth+u[0]*t,y+n[1]*depth+u[1]*t)<.001
            mitered+=1
(out/'audit.json').write_text(json.dumps({
    'status':'PASS','checkedFloorPlans':len(sheets),'checkedOpenings':checked,
    'checkedWindowPanes':panes,'checkedRoofInterfaces':len(roof),'watertightRoofShells':len(roof_shells),'ifc':ifc,
    'verifiedPlanEnvelope':registered,
    'identifiedRoofPlaneCrossings':len(joins['planeCrossings']),
    'verifiedBuiltValleys':verified_valleys,'verifiedPlanWallSoffitConnections':bearings,
    'miteredPlanWallCorners':mitered,'maxWindowStationDeviationFt':round(max(centers,default=0),6),
    'buriedTrimRemovedFt':round(sum(r['lengthFt']-r['exposedFt'] for r in joins['runs']),3),
    'assumptions':d['notes'],'visualParity':'not scored by geometry checks',
},indent=2)+'\n')
