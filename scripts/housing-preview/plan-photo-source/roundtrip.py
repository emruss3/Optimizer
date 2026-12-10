"""Reimport outputs and check actual geometric openings, panes and trim."""
import json
from collections import Counter
from pathlib import Path
import sys
from xml.etree import ElementTree as ET

import bpy
from mathutils import Vector
from mathutils.geometry import intersect_point_line
from mathutils.bvhtree import BVHTree
import math

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from wall_join import miter_slopes,unit,outward
from interior import wall_point
from fitout import axes, components, basin_rects, to_world, peninsula_outline, shower_outline
sys.path.insert(0,str(HERE.parent/'gladeview-source'))
from verify_ifc import check

out=Path(sys.argv[sys.argv.index('--')+1])
d=json.loads((out/'geometry.json').read_text())
roof=json.loads((out/'roof-interfaces.json').read_text())
ifc=check(out/'model.ifc',d,roof)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(out/'model.glb'))
meshes={ob.name:[ob.matrix_world@v.co/.3048 for v in ob.data.vertices] for ob in bpy.context.scene.objects if ob.type=='MESH'}
xml=[ET.parse(out/f'{f["id"]}-plan.svg') for f in d['levels']]
sheets=[{e.get('data-opening'):e for e in tree.iter() if e.get('data-opening')} for tree in xml]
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
source_sashes={}
arched_entries={}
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
        walls=[vertices for name,vertices in meshes.items() if name.startswith(f'L{w["story"]}:wall:{w["wall"]}:')
               and ':arch-shoulder:' not in name]
        assert walls
        for v in walls:
            a,b=min((p-start).dot(u) for p in v),max((p-start).dot(u) for p in v)
            low,high=min(p.z for p in v),max(p.z for p in v)
            assert min(b,t)-max(a,s)<.001 or min(high,Z)-max(low,z)<.001, f'Wall intrudes into {oid}'
            cross=Vector((-u.y,u.x,0))
            assert abs(max((p-start).dot(cross) for p in v)-min((p-start).dot(cross) for p in v)-d['wallFt'])<.001
        assert any(name.startswith(oid+':casing') for name in meshes)
        if o.get('archProfile'):
            casing=[v for n,v in meshes.items() if n.startswith(oid+':casing-arch:')]
            assert len(casing)==len(o['archProfile'])-1 and oid+':door-head-glass' in meshes
            assert len([v for n,v in meshes.items() if f':arch-shoulder:{oid}:' in n])==len(casing)
            for q,H in o['archProfile']:
                assert any(abs((p-start).dot(u)-q)<.002 and abs(p.z-(z+H))<.002 for vv in casing for p in vv)
            arched_entries[o['label']]=len(casing)
        if o['kind']=='window':
            lights=[v for name,v in meshes.items() if name.startswith(oid+':lite:')]
            if 'liteLayout' in o:
                assert len(lights)==len(o['liteLayout']), oid
                for S,c,r,x0,x1,z0,z1 in o['liteLayout']:
                    P=meshes[f'{oid}:lite:{S}-{c}-{r}']
                    extent=(min((p-start).dot(u) for p in P),max((p-start).dot(u) for p in P),
                            min(p.z for p in P),max(p.z for p in P))
                    assert max(abs(x-y) for x,y in zip(extent,(s+x0,s+x1,z+z0,z+z1)))<.002, oid
                source_sashes[o['label']]=[len(o['sashes']),len(lights)]
            else:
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
interior_audit={}
if detail:=d.get('interior'):
    def tree(names):
        vertices=[];polys=[]
        for name in names:
            ob=bpy.data.objects[name]
            start=len(vertices)
            vertices.extend(meshes[name])
            polys.extend([start+k for k in p.vertices] for p in ob.data.polygons)
        assert vertices and polys, names
        return BVHTree.FromPolygons(vertices,polys)
    def hits(bvh,origin,direction,distance):
        return bvh.ray_cast(Vector(origin),Vector(direction),distance)[0] is not None
    def tagged(sheet,attr):
        return {o.get(attr) for o in sheet.iter() if o.get(attr)}
    target=tree(['L1:slab'])
    x,y,X,Y=detail['stairs']['upperVoidFt']
    z=d['levels'][1]['baseFt']
    probes=0
    for i in range(12):
        for k in range(22):
            p=(x+(X-x)*(i+.5)/12,y+(Y-y)*(k+.5)/22,z+.3)
            assert not hits(target,p,(0,0,-1),d['slabFt']+.7),'Upper slab blocks intended stair void'
            probes+=1
    assert hits(target,(X+.20,(y+Y)/2,z+.3),(0,0,-1),d['slabFt']+.7),'Adjacent floor missing'
    names=[k for k in meshes if k.startswith('I-main-stair:T')]
    treads=detail['stairs']['treads']
    assert len(names)==len(treads)
    for node in treads:
        v=meshes['I-main-stair:'+node['id']]
        assert abs(max(p.z for p in v)-node['topFt'])<.001
        assert all(any(math.hypot(p.x-x,p.y-y)<.001 for p in v) for x,y in node['ring'])
    interior_audit={'stairs':len(treads), 'clearUpperSlabProbes':probes,'floorPlans':[]}
    for idx,floor in enumerate(detail['floors']):
        sheet=xml[idx]
        assert tagged(sheet,'data-tread')=={t['id'] for t in treads}
        doors=floor['doors']
        assert tagged(sheet,'data-interior-door')=={d1['id'] for d1 in doors}
        assert tagged(sheet,'data-fixture')=={o['id'] for o in floor['fixtures']}
        assert tagged(sheet,'data-room')==set(floor['rooms'])
        fixture_checks=0
        fitout_checks=Counter()
        checked_profiles={}
        by_id={o['id']:o for o in floor['fixtures']}
        base=d['levels'][idx]['baseFt']
        for o in floor['fixtures']:
            prefix='I-'+o['id']+':'
            nn=[key for key in meshes if key.startswith(prefix)]
            vv=[v for name in nn for v in meshes[name]]
            assert vv, o['id']
            x,y,X,Y=o['rect']
            assert all(x-.002<=v.x<=X+.002 and y-.002<=v.y<=Y+.002 for v in vv), o['id']
            if parts:=components(o,by_id):
                assert {prefix+part for part,mat,sect in parts}==set(nn),o['id']
                fitout_checks[o['type']]+=1
            h=o['heightFt']
            form=o.get('form')
            if form in ('curved-peninsula','clipped-shower'):
                cut=form=='clipped-shower'
                part='pan' if cut else 'curved-worktop'
                ring=(shower_outline if cut else peninsula_outline)(o)
                outline=[to_world(o,u,v) for u,v in ring]
                el=next(e for e in sheet.iter() if e.get('data-fixture')==o['id'])
                drawn=el.get('points').split()
                assert el.get('data-traced-profile')==form and len(drawn)==len(outline)
                for p,(x,y) in zip(drawn,outline):
                    px,py=map(float,p.split(','))
                    assert math.hypot(px-x,py+y)<.0002
                    assert any(math.hypot(q.x-x,q.y-y)<.001 for q in meshes[prefix+part])
                bvh=tree([prefix+part])
                w,d1=axes(o)
                start=base+(.13 if cut else h+.10)
                for a,b,occupied in ((.08,.08,False),(.62,.62,True)):
                    pt=to_world(o,a*w,b*d1)
                    assert hits(bvh,(*pt,start),(0,0,-1),.21)==occupied,(o['id'],a,b)
                if cut:
                    glass=meshes[prefix+'diagonal-glass-door']
                    assert len(glass)>=8
                    span=[max(p[axis] for p in glass)-min(p[axis] for p in glass) for axis in (0,1)]
                    assert min(span)>.5,o['id']
                checked_profiles[o['id']]={'form':form,'matchedVertices':len(outline),'solidProbes':2}
            if o['type'] in ('sink','vanity'):
                host=o.get('host')
                solid=tree(nn+([k for k in meshes if k.startswith('I-'+host+':')] if host else []))
                for x,X,y,Y in basin_rects(o):
                    pos=(*to_world(o,(x+X)/2,(y+Y)/2),base+h+.10)
                    assert not hits(solid,pos,(0,0,-1),.19),f'{o["id"]} has a blocked basin'
                    assert hits(solid,pos,(0,0,-1),.52),f'{o["id"]} has no basin floor'
                    fitout_checks['openBasin']+=1
            if o['type']=='fireplace':
                w,d1=axes(o)
                p=to_world(o,w/2,.12*d1);q=to_world(o,w/2,.90*d1)
                ray=Vector((q[0]-p[0],q[1]-p[1],0)).normalized()
                solid=tree(nn)
                assert not hits(solid,(*p,base+1.1),ray,.62*d1),f'{o["id"]} has a blocked firebox'
                assert hits(solid,(*p,base+1.1),ray,.80*d1),f'{o["id"]} lacks a liner'
                fitout_checks['openFirebox']+=1
            fixture_checks+=1
        for door in doors:
            w=floor['walls'][door['host']]
            family='I-'+w['id']+':'
            bvh=tree([k for k in meshes if k.startswith(family)])
            t=door['stationFt']+door['widthFt']/2
            ox,oy=wall_point(w,t,-1)
            qx,qy=wall_point(w,t,0)
            direction=(qx-ox,qy-oy,0)
            assert not hits(bvh,(ox,oy,w['baseFt']+3),direction,2),door['id']
            assert hits(bvh,(ox,oy,w['baseFt']+door['heightFt']+.12),direction,2),door['id']
            assert sum(k.startswith('I-'+door['id']+':leaf-') for k in meshes)=={
                'single':1,'double':2,'bifold':4}[door['operation']],door['id']
        dims={}
        for rid,room in floor['rooms'].items():
            if 'dimensionFaces' not in room:
                continue
            for ix,pair in enumerate(room['dimensionFaces']):
                for station,offset,host in pair:
                    if host=='envelope':
                        matches=[w for w in d['elevations'] if w['story']==idx and
                                 abs(w['a'][ix]-station)<.001 and abs(w['b'][ix]-station)<.001]
                        assert matches, (rid,station)
                        prefixes=[f'L{idx}:wall:{w["wall"]}:' for w in matches]
                    else:
                        prefixes=['I-'+host+':']
                    vv=[v for name in meshes if any(name.startswith(p) for p in prefixes) for v in meshes[name]]
                    assert any(abs(p[ix]-station-offset)<.001 for p in vv), (rid,station,offset)
            dims[rid]=[round(nn,4) for nn in room['dimensionsFt']]
        interior_audit['floorPlans'].append({'level':idx,'spaces':len(floor['rooms']),
            'fixtures':fixture_checks,'verifiedFitout':dict(fitout_checks),'verifiedTracedProfiles':checked_profiles,
            'clearHostedDoorways':len(doors),
            'dimensionedFromExportedWallFacesFt':dims})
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
        # The edge passes through the fascia's actual end segment, not its corner.
        # Measuring to a corner incorrectly rejects a sound wider cornice profile.
        assert on_roof_edge(interface['fascia'],p), interface['fascia']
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
    'sourceSashAssemblies':source_sashes,'sourceArchedEntries':arched_entries,
    **({'interiorChecks':interior_audit} if interior_audit else {}),
},indent=2)+'\n')
