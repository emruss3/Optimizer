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
garage_opening=next(o for o in j['openings'] if o['label']=='Garage overhead')
assert garage_opening['id']+':flush-sections' in ob and garage_opening['id']+':bottom-seal' in ob
assert garage_opening['id']+':raised-panels' not in ob
assert check(p/'Gladeview.ifc',j)['hostedOpenings']==mesh_pass
a.update(glbRoundtrip='PASS',registeredFloorPlans=2,roundtripHostedOpenings=mesh_pass,sourceFiles=j['sourceHashes'])
garage=j['garage'];gross=sum(l['grossStudySf'] for l in j['levels'])
g=(garage['x1']-garage['x0'])*(garage['y1']-garage['y0'])
a['areaStudy']={'grossPlatesSf':round(gross,1),'garagePlateSf':round(g,1),
                'grossLessGarageSf':round(gross-g,1),'listingFinishedSf':2641,
                'method':'Scaled exterior plates less nominal garage; no measurement certification or option reconciliation.'}
(p/'Gladeview-audit.json').write_text(json.dumps(a,indent=2)+'\n')
print(f'Round-trip compared both SVGs and {mesh_pass} actual GLB wall voids to the IFC host graph.')
