"""Reimport generated GLB and check the generated plans and projection geometry."""
import sys,math,json,xml.etree.ElementTree as ET
from pathlib import Path
import bpy
from mathutils import Vector
sys.path.insert(0,str(Path(__file__).resolve().parent))
from intake import inside
from glazing_layout import layout
from verify_ifc import check as check_ifc
p,out=map(Path,sys.argv[sys.argv.index('--')+1:]);j=json.loads(p.read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(out/'Warwick-generated.glb'))
D=bpy.data.objects
def vertices(ob):return [tuple(v/.3048 for v in ob.matrix_world@p.co) for p in ob.data.vertices]
def lite_vertices(id):
 return [p for ob in D if ob.name.startswith(id+':lite:') for p in vertices(ob)]
def checked_panes(id,pattern,station,span,sill,height,project):
 expected,_=layout(station,span,sill,height,pattern)
 objs={o.name.removeprefix(id+':lite:'):o for o in D if o.name.startswith(id+':lite:')}
 assert set(objs)=={m[0] for m in expected},(id,len(objs),len(expected))
 for name,a,b,c,d in expected:
  vs=vertices(objs[name]);x=[project(q) for q in vs];z=[q[2] for q in vs]
  assert all(close(n,t) for n,t in zip([min(x),max(x),min(z),max(z)],[a,b,c,d])),(id,name)
 return {'id':id,'individualGlassPanes':len(objs),'sourceConfidence':pattern['confidence']}
pane_audit=[]
def close(x,y):return abs(x-y)<.003
popouts=[]
for i,name in enumerate(('main','upper')):
 svg=ET.parse(out/f'Warwick-{name}-plan.svg')
 lines={e.get('data-opening'):e for e in svg.iter() if e.get('data-opening')}
 bo={e.get('data-popout'):e for e in svg.iter() if e.get('data-popout')}
 for e in j['elevations']:
  if e['story']!=i:continue
  a,b,L=e['a'],e['b'],e['lengthFt'];u=(b[0]-a[0])/L;v=(b[1]-a[1])/L
  proj=lambda p:(p[0]-a[0])*u+(p[1]-a[1])*v
  for o in e['openings']:
   id=o['id'];s=o['offsetFt'];t=s+o['widthFt'];z=e['bottomFt']+o['sillFt'];Z=z+o['heightFt']
   line=lines[id]
   for k,q in ((1,s),(2,t)):assert close(proj((float(line.get(f'x{k}')),-float(line.get(f'y{k}')))),q),id
   pattern=j['panePatterns'].get(id)
   if pattern:
    pane_audit.append(checked_panes(id,pattern,s,t-s,z,Z-z,proj))
    assert ':perimeter' not in id
    pts=lite_vertices(id)
    actual=min(map(proj,pts)),max(map(proj,pts)),min(p[2] for p in pts),max(p[2] for p in pts)
    if id!='M-9-499':assert all(close(a,b) for a,b in zip(actual,(s,t,z,Z))),(id,actual)
    else:
     solid=vertices(D[id+':solid'])
     assert close(min(p[2] for p in solid),z) and close(max(p[2] for p in pts),Z)
   else:
    pts=vertices(D[id+':infill'])
    actual=min(map(proj,pts)),max(map(proj,pts)),min(p[2] for p in pts),max(p[2] for p in pts)
    assert all(close(a,b) for a,b in zip(actual,(s,t,z,Z))),(id,actual)
   if feature:=o.get('popout'):
    assert id in bo
    outline=[tuple(map(float,q.split(','))) for q in bo[id].get('points').split()]
    depth=max(P[0] for P in vertices(D[id+':popout']))-a[0]
    assert close(depth,feature['depthFt']) and close(max(q[0] for q in outline)-a[0],depth),(id,depth)
    # The opening center is not covered by host masonry in the generated mesh.
    C=(s+t)/2;test=Vector(((a[0]+u*C)*.3048+.55,(a[1]+v*C)*.3048,(z+Z)*.5*.3048))
    for ob in D:
     if ob.name.startswith(f'L{i}:wall:{e["wall"]}:'):
      inv=ob.matrix_world.inverted();hit,*_=ob.ray_cast(inv@test,(inv.to_3x3()@Vector((-1,0,0))).normalized(),distance=.75)
      assert not hit,(id,ob.name)
    popouts.append({'opening':id,'depthFt':depth})
G=lite_vertices('garage-dormer');a=j['dormer']
pane_audit.append(checked_panes('garage-dormer',j['panePatterns']['garage-dormer'],a['yardCenterFt']-a['glassWidthFt']/2,a['glassWidthFt'],a['glassSillFt'],a['glassHeightFt'],lambda p:p[1]))
geo=j['gableLight']
pane_audit.append(checked_panes('court-gable-light',j['panePatterns']['court-gable-light'],geo['x'][0],geo['x'][1]-geo['x'][0],geo['bottomFt'],geo['topFt']-geo['bottomFt'],lambda p:p[0]))
expected_counts={'U-3-681':18,'M-11-672':24,'M-3-292':18,'garage-dormer':30}
assert all(next(z['individualGlassPanes'] for z in pane_audit if z['id']==k)==v for k,v in expected_counts.items())
measured=dict(glassWidthFt=max(p[1] for p in G)-min(p[1] for p in G),glassHeightFt=max(p[2] for p in G)-min(p[2] for p in G))
assert all(close(measured[k],a[k]) for k in measured)
roof=vertices(D['architectural-roof'])
live_x=max(x for x,y in j['levels'][1]['outlineFt'])
live=max(z for x,y,z in roof if close(x,live_x))
garage=max(z for x,y,z in roof if x>60 and close(y,j['gableLight']['y']))
assert live>garage and close(garage,j['dormer']['mainPeakFt'])
# Entries and paving must survive in the deliverable mesh and the drawings.
port=j['portico'];entry=vertices(D['entry-canopy-soffit'])
port_depth=max(v[0] for v in entry)-port['wallXFt']
assert close(port_depth,port['depthFt'])
port_xml=ET.parse(out/'Warwick-main-plan.svg').find('.//*[@data-portico]')
assert port_xml is not None
assert close(max(float(t.split(',')[0]) for t in port_xml.get('points').split())-port['wallXFt'],port_depth)
lo,hi=port['roofSpanYFt']
roof_front=vertices(D['entry-canopy-drip'])
assert close(min(p[1] for p in roof_front),lo) and close(max(p[1] for p in roof_front),hi)
span_svg=[-float(t.split(',')[1]) for t in port_xml.get('points').split()]
assert close(min(span_svg),lo) and close(max(span_svg),hi)
entry_e=next(e for e in j['elevations'] if any(o['id']==port['hostOpening'] for o in e['openings']))
assert close(lo,min(entry_e['a'][1],entry_e['b'][1])) and close(hi,max(entry_e['a'][1],entry_e['b'][1]))
assert min(p[2] for p in entry)>max(p[2] for p in lite_vertices(port['hostOpening']))
clear_gap=min(p[2] for p in lite_vertices('U-3-681'))-max(p[2] for p in lite_vertices('M-11-672'))
o_by_id={o['id']:o for o in j['openings']}
L,U=(o_by_id[id] for id in ('M-11-672','U-3-681'))
level_base=lambda o:j['levels'][o['story']]['baseFt']
assert clear_gap>0 and close(clear_gap,level_base(U)+U['sillFt']-level_base(L)-L['sillFt']-L['heightFt'])
for name in ('entry-canopy-roof','entry-treads','entry-return-left','entry-return-right','garage-court-pavers','architectural-dormer-cap','dormer-cheeks','dormer-eave-fascia','dormer-eave-drip','living-front-rake','garage-front-rake','M-6-1141:raised-panels','center-return-shingles','center-shed-lapped-fascia','L1:wall:1:center-cladding','U-3-681:sash-rows'):
 assert name in D,name
year=ET.parse(out/'Warwick-site-court.svg').find('.//*[@data-driveway]')
assert year is not None
drive=j['driveway']
points=[tuple(map(float,p.split(','))) for p in year.attrib['points'].split()]
mesh=vertices(D['garage-court-pavers'])
for (x,y),(sx,sy) in zip(drive['pointsFt'],points):
 assert close(x,sx) and close(y,-sy)
 assert any(close(x,px) and close(y,py) for px,py,pz in mesh)
garage_e=next(e for e in j['elevations'] if any(o['id']=='M-6-1141' for o in e['openings']))
A,B=garage_e['a'],garage_e['b'];door=next(o for o in garage_e['openings'] if o['id']=='M-6-1141')
door_edges=sorted([A[0]-door['offsetFt'],A[0]-door['offsetFt']-door['widthFt']])
at_threshold=sorted(x for x,y in drive['pointsFt'] if close(y,drive['garageYFt']))
assert at_threshold[0]<door_edges[0]<door_edges[1]<at_threshold[-1]
def check_sash(id):
 o=next(o for o in j['openings'] if o['id']==id);ob=D[id+':mullions']
 assert len(ob.data.vertices)>=8*(o['sash']['columns']-1)
 return {'id':id,'style':o['sash']['style'],'columns':o['sash']['columns'],'widthFt':o['widthFt'],'heightFt':o['heightFt']}
sashes=[check_sash(k) for k in ('M-11-672','U-3-681','M-3-292')]
base,upper=[l['outlineFt'] for l in j['levels']]
xs,ys=(sorted({p[axis] for p in base+upper}) for axis in (0,1))
overshoot=sum((X-x)*(Y-y) for x,X in zip(xs,xs[1:]) for y,Y in zip(ys,ys[1:])
              if inside((x+X)/2,(y+Y)/2,upper) and not inside((x+X)/2,(y+Y)/2,base))
assert overshoot<1e-5,overshoot
assert len(popouts)==2 and len(j['openings'])==33
unique=[len(ET.parse(out/f'Warwick-{k}-plan.svg').findall('.//*[@data-stair]')) for k in ('main','upper')]
assert unique==[1,1] and 'shared-main-stair' in D
# Reproject final mesh to the reviewed image camera. The photo is oblique
# and uncalibrated, so these are residuals for review, not survey tolerances.
cam=j['camera'];position=cam['locationFt'];yaw,pitch=cam['yawRad'],cam['pitchRad']
f=cam['focalPixels'];sx,sy=cam['principalPixels']
u=(math.cos(yaw),math.sin(yaw),0)
right=(u[1],-u[0],0)
forward=(u[0]*math.cos(pitch),u[1]*math.cos(pitch),math.sin(pitch))
up=(-u[0]*math.sin(pitch),-u[1]*math.sin(pitch),math.cos(pitch))
def pixel(p):
 d=tuple(a-b for a,b in zip(p,position))
 dot=lambda q:sum(a*b for a,b in zip(d,q))
 return [sx+f*dot(right)/dot(forward),sy-f*dot(up)/dot(forward)]
reference=[]
for mark,mesh in [('livingLower','M-11-672'),('livingUpper','U-3-681'),
                  ('garageSide','M-3-292'),('dormerGlass','garage-dormer')]:
 pts=[pixel(v) for v in lite_vertices(mesh)]
 x1,y1,x2,y2=j['referenceMarks'][mark]
 box=[min(p[0] for p in pts),min(p[1] for p in pts),max(p[0] for p in pts),max(p[1] for p in pts)]
 reference.append({'feature':mark,'sourceBoxPx':[x1,y1,x2,y2],'projectedBoxPx':[round(x,2) for x in box],
                   'centroidOffsetPx':round(math.dist(((x1+x2)/2,(y1+y2)/2),((box[0]+box[2])/2,(box[1]+box[3])/2)),2)})
lower,upper=reference[:2]
source_gap=lower['sourceBoxPx'][1]-upper['sourceBoxPx'][3]
projected_gap=lower['projectedBoxPx'][1]-upper['projectedBoxPx'][3]
assert abs(projected_gap-source_gap)<5,(source_gap,projected_gap)
dormer_ref=next(x for x in reference if x['feature']=='dormerGlass')
source_width=dormer_ref['sourceBoxPx'][2]-dormer_ref['sourceBoxPx'][0]
render_width=dormer_ref['projectedBoxPx'][2]-dormer_ref['projectedBoxPx'][0]
assert dormer_ref['centroidOffsetPx']<4 and abs(render_width-source_width)<7,reference
assert next(x['centroidOffsetPx'] for x in reference if x['feature']=='livingUpper')<8,reference
upper_sash=next(o for o in j['openings'] if o['id']=='U-3-681')['sash']
assert upper_sash['columns']==upper_sash['rows']==3
deck=vertices(D['center-return-shingles'])
assert max(p[2] for p in deck)-min(p[2] for p in deck)>3.5
for key in ('stone','roof','siding','paver'):
 mat=bpy.data.materials.get(key)
 assert mat and sum(n.type=='TEX_IMAGE' for n in mat.node_tree.nodes)>=2,key
glass=bpy.data.materials.get('glass').node_tree.nodes.get('Principled BSDF')
assert glass.inputs['Transmission Weight'].default_value>.7
bim=check_ifc(out/'Warwick-model.ifc',j)
report=dict(status='PASS',bim=bim,entryRoofSpanFt=hi-lo,stackedClearGapFt=round(clear_gap,3),
 projectedStackedGapPx=round(projected_gap,2),sourceStackedGapPx=source_gap,checkedOpenings=len(j['openings']),checkedFloorPlans=2,upperOutsideMainSf=overshoot,dormer=measured,dormerFaceSpanFt=a['faceSpanFt'],roofPeaksFt={'living':live,'garage':garage},popouts=popouts,entryCanopyDepthFt=port_depth,drivewayAtGarageFt=at_threshold,verifiedSashes=sashes,centerReturnRiseFt=round(max(p[2] for p in deck)-min(p[2] for p in deck),3),dormerProjectedWidthPx=round(render_width,2),dormerSourceWidthPx=source_width,individuallyVerifiedGlazing=pane_audit,photoProjection=reference,garageDepthFt=j['garageDepthFt'],
 statement='Verification uses re-imported GLB mesh and fresh SVG outputs. Source is a registered design study, not a survey.')
(out/'Warwick-generation-checks.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2))
