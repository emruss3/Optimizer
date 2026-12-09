"""Independent export checks from reimported GLB and the two generated SVG sheets."""
import json,sys,math,xml.etree.ElementTree as ET
from pathlib import Path
import bpy
from mathutils import Vector
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from intake import inside,edges
from photo_fit import PhotoCamera
from roof_edges import ROOF_NAMES
from verify_ifc import check
p=Path(sys.argv[sys.argv.index('--')+1])
j=json.loads((p/'Gladeview-geometry.json').read_text())
a=json.loads((p/'Gladeview-audit.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(p/'Gladeview.glb'))
ob=bpy.data.objects
def points(obj):
 return [tuple(co/.3048 for co in obj.matrix_world @ v.co) for v in obj.data.vertices]
tol=.003
assert 'shared-main-stair' in ob and 'Garage drive slab' in ob
glade_door=next(o for o in j['openings'] if o['label']=='Front swing door')
door=e=next(e for e in j['elevations'] if glade_door in e['openings'])
assert e['story']==0 and abs(e['a'][1])<tol
mesh_pass=0
max_window_station=0
for i,level in enumerate(j['levels']):
 sheet=ET.parse(p/f'Gladeview-{level["id"]}-plan.svg')
 lines={t.attrib['data-opening']:t for t in sheet.iter() if 'data-opening' in t.attrib}
 assert sheet.find('.//*[@data-stair]') is not None
 shell=j['levels'][0]['outlineFt']
 def on_base(x,y):
  return inside(x,y,shell) or any(
      (abs(A[0]-B[0])<tol and abs(x-A[0])<tol and min(A[1],B[1])-tol<=y<=max(A[1],B[1])+tol)
      or (abs(A[1]-B[1])<tol and abs(y-A[1])<tol and min(A[0],B[0])-tol<=x<=max(A[0],B[0])+tol)
      for A,B in edges(shell))
 assert all(on_base(x,y) for x,y in level['outlineFt'])
 for e in (e for e in j['elevations'] if e['story']==i):
  x,y=e['a'];X,Y=e['b'];span=e['lengthFt'];v=((X-x)/span,(Y-y)/span)
  no=(-v[1],v[0]);prefix=f"L{i}:wall:{e['wall']}:"
  walls=[o for o in ob if o.name.startswith(prefix)]
  assert walls,prefix
  for o in e['openings']:
   id=o['id'];h=o['heightFt'];s=o['offsetFt'];t=s+o['widthFt']
   assert lines[id].attrib['data-kind']==o['kind']
   xy=[(float(lines[id].attrib[f'x{k}']),-float(lines[id].attrib[f'y{k}'])) for k in (1,2)]
   pos=lambda p:(p[0]-x)*v[0]+(p[1]-y)*v[1]
   assert abs(pos(xy[0])-s)<tol and abs(pos(xy[1])-t)<tol,id
   c=(s+t)/2
   Z=e['bottomFt']+o['sillFt']+h/2
   ray=Vector((-no[0],-no[1],0))
   origin=Vector((x+v[0]*c+no[0]*.42,y+v[1]*c+no[1]*.42,Z))*.3048
   # Check the trim-cap crossing as well as the center ray. The garage cap
   # previously passed the center check while projecting through the door.
   heights=[Z]+([3.555] if e['bottomFt']+o['sillFt']<3.555<Z+h/2 else [])
   for z in heights:
    origin.z=z*.3048
    for w in walls:
     inv=w.matrix_world.inverted()
     hit,*_=w.ray_cast(inv@origin,(inv.to_3x3()@ray).normalized(),distance=.34)
     assert not hit,(id,w.name,z)
   fillings=[o1 for o1 in ob if o1.name.startswith(id+':lite:') or o1.name==id+':leaf']
   assert fillings,id
   R=[pos(p) for obj in fillings for p in points(obj)]
   assert min(R)>=s-.02 and max(R)<=t+.02 and max(R)-min(R)>.36*(t-s),id
   if o['kind']=='window':
    dev=abs((min(R)+max(R)-s-t)/2)
    assert dev<tol,(id,dev)
    max_window_station=max(max_window_station,dev)
   mesh_pass+=1
assert mesh_pass==len(j['openings'])
camera=PhotoCamera(j['camera'])
roof=points(ob['Main long hipped roof'])
left_fit={}
for k,v in j['leftRoof'].items():
 actual=min(roof,key=lambda p:math.dist(p,v))
 assert math.dist(actual,v)<tol,(k,actual,v)
 px=camera.project(actual);mark=j['photoMarks']['leftRoof'][k]
 assert math.dist(px,mark)<.1,(k,px,mark)
 left_fit[k]={'meshPx':[round(q,3) for q in px],'photoPx':mark,
              'residualPx':round(math.dist(px,mark),4)}
a['sourceFits']['leftRoofReimported']=left_fit
trim={}
for key,name in ROOF_NAMES.items():
 fascia=points(ob[name+' fascia'])
 soffit=points(ob[name+' soffit'])
 surface={'top':fascia,'lip':soffit,'inner':soffit}
 fit=[]
 for part,mesh in surface.items():
  for v,mark in zip(j['roofEdges'][key][part],j['photoMarks']['roofEdges'][key][part]):
   actual=min(mesh,key=lambda p:math.dist(v,p))
   assert math.dist(v,actual)<tol,(name,part,v,actual)
   error=math.dist(camera.project(actual),mark)
   assert error<.1,(name,part,mark,error)
   fit.append(round(error,4))
 assert ob[name+' soffit seams'].data.polygons
 trim[key]={'checkedLandmarks':len(fit),'maxProjectionErrorPx':max(fit)}
a['sourceFits']['trimEdgesReimported']=trim
# An accurately projected vertex can still be blocked by another roof plane.
# Require the same trim faces visible in the photo to be the first ray hit.
scene=bpy.context.scene;deps=bpy.context.evaluated_depsgraph_get()
origin=Vector(camera.location)*.3048
visible={}
for surface,marks in j['photoMarks']['roofJunctions']['firstHit'].items():
 for uv in marks:
  vector=Vector(camera.at(uv,1,0))*.3048-origin
  hit,_,_,_,obj,_=scene.ray_cast(deps,origin,vector.normalized())
  assert hit and obj.name==surface,(uv,surface,obj.name if hit else 'background')
 visible[surface]=len(marks)
a['sourceFits']['roofVisibilityReimported']=visible

# Verify actual mesh edges, not just anchor coordinates. Each boundary must
# occur on both objects as a continuous edge in the reimported model.
edge_cache={}
def check_rail(name,rail):
 if name not in edge_cache:
  obj=ob[name];verts=points(obj)
  edge_cache[name]=[(verts[e.vertices[0]],verts[e.vertices[1]]) for e in obj.data.edges]
 for p,q in zip(rail,rail[1:]):
  def match(x,y):return max(math.dist(x,p),math.dist(y,q))<tol
  assert any(match(x,y) or match(y,x) for x,y in edge_cache[name]),(name,p,q,'open or split seam')
 return len(rail)-1
roof_manifest=json.loads((p/'Gladeview-roof-interfaces.json').read_text())
interfaces=roof_manifest['runs']
assert {run['roof'] for run in interfaces}==set(j['requiredRoofNames'])
seams=0;corners={}
plumb_walls=set()
for run in interfaces:
 for key,left,right in (('top','roof','fascia'),('lip','fascia','soffit'),('wallRail','soffit','wall')):
  n=check_rail(run[left],run[key]);check_rail(run[right],run[key]);seams+=n
 check_rail(run['soffit'],run['inner'])
 wall=ob[run['wall']]
 for face in wall.data.polygons:
  normal=(wall.matrix_world.to_3x3()@face.normal).normalized()
  assert abs(normal.z)<.002,(run['wall'],'wall is not plumb',tuple(normal))
 plumb_walls.add(run['wall'])
 for i in (0,-1):
  key=(run['roof'],tuple(run['top'][i]))
  for lip,inner in corners.setdefault(key,[]):
   assert math.dist(lip,run['lip'][i])<tol and math.dist(inner,run['inner'][i])<tol,(key,'open corner')
  corners[key].append((run['lip'][i],run['inner'][i]))
 if run['bearing'] is not None:
  check_rail(run['wall'],run['bearing'])
for crest in roof_manifest['ridges']:
 name=crest['roof'];pair=crest['line']
 check_rail(name,pair)
 roof_obj=ob[name];verts=points(roof_obj)
 face_count=sum(all(any(math.dist(verts[i],pt)<tol for i in face.vertices)
                    for pt in pair) for face in roof_obj.data.polygons)
 assert face_count==2,(name,crest['kind'],'not a shared edge between two roof faces',face_count)
for name in roof_manifest['builtValley']['flashing']:
 check_rail(name,roof_manifest['builtValley']['centerRail'])
ap=next(o for o in j['openings'] if o['label']=='Bedroom 3 front')
host=next(w for w in j['elevations'] if ap in w['openings'])
depth=[]
for name in (ap['id']+':plan-to-screen jamb',ap['id']+':plan-to-screen head and sill'):
 members=[o for o in ob if o.name.startswith(name)]
 assert members,name
 for element in members:
  ys=[p[1] for p in points(element)]
  assert abs(max(ys)-host['a'][1]-.06)<tol
  depth.append(max(ys)-min(ys))
a['windowAlignment']={'maxPlanToGlassHorizontalStationFt':round(max_window_station,6),
                      'bedroom3PlanToPhotoScreenRevealDepthFt':round(min(depth),3),
                      'bedroom3Assumption':'Source plan wall and floor stay fixed. The photographed front screen has a modeled reveal; no habitable area added.'}
a['roofInterfaceRoundtrip']={'runs':len(interfaces),'continuousSeams':seams,'verifiedBuiltValleys':1,
                             'plumbWallReturns':len(plumb_walls),
                             'threeDimensionalToleranceFt':tol,
                             'ridgeAndValleyJoins':len(roof_manifest['ridges']),
                             'sharedCorners':sum(len(v)-1 for v in corners.values())}
garage_opening=next(o for o in j['openings'] if o['label']=='Garage overhead')
assert garage_opening['id']+':flush-sections' in ob and garage_opening['id']+':bottom-seal' in ob
assert garage_opening['id']+':raised-panels' not in ob
assert check(p/'Gladeview.ifc',j,interfaces)['hostedOpenings']==mesh_pass
a.update(glbRoundtrip='PASS',registeredFloorPlans=2,roundtripHostedOpenings=mesh_pass,sourceFiles=j['sourceHashes'])
garage=j['garage'];gross=sum(l['grossStudySf'] for l in j['levels'])
g=(garage['x1']-garage['x0'])*(garage['y1']-garage['y0'])
a['areaStudy']={'grossPlatesSf':round(gross,1),'garagePlateSf':round(g,1),
                'grossLessGarageSf':round(gross-g,1),'listingFinishedSf':2641,
                'method':'Scaled exterior plates less nominal garage; no measurement certification or option reconciliation.'}
(p/'Gladeview-audit.json').write_text(json.dumps(a,indent=2)+'\n')
print(f'Round-trip compared both SVGs and {mesh_pass} actual GLB wall voids to the IFC host graph.')
