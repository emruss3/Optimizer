"""Export Dogwood's coordinated exterior as IFC4, with plan-backed window voids.

python export_dogwood_ifc.py MESH.json PROBE_SCHEDULE.json MODEL.reference.json OUTPUT.ifc
Requires IfcOpenShell. Geometry is in metres and derives from the exact GLB.
"""
from collections import defaultdict
from pathlib import Path
import json
import re
import sys
import uuid

import ifcopenshell
import ifcopenshell.guid

FT=.3048
mesh_file, schedule_file, reference_file, target=map(Path,sys.argv[1:])
m,p,r=(json.loads(f.read_text()) for f in (mesh_file,schedule_file,reference_file))
p,=p
assert m['meshSha256']==p['sha256']==r['meshSha256']
mesh=m['meshes']
def gid(name):return ifcopenshell.guid.compress(uuid.uuid5(uuid.NAMESPACE_URL,'Dogwood/mj01/'+name).hex)
f=ifcopenshell.file(schema='IFC4')
create=f.create_entity
pt=create('IfcCartesianPoint',(0.,0.,0.))
wcs=create('IfcAxis2Placement3D',pt)
context=create('IfcGeometricRepresentationContext',None,'Model',3,0.00001,wcs)
body=create('IfcGeometricRepresentationSubContext',ContextIdentifier='Body',ContextType='Model',
            ParentContext=context,TargetView='MODEL_VIEW')
metre=create('IfcSIUnit',UnitType='LENGTHUNIT',Name='METRE')
units=create('IfcUnitAssignment',[metre])
root=create('IfcProject',GlobalId=gid('project'),Name='Dogwood Craftsman — exterior coordination',RepresentationContexts=[context],UnitsInContext=units)
site=create('IfcSite',GlobalId=gid('site'),Name='Catalog site',CompositionType='ELEMENT')
building=create('IfcBuilding',GlobalId=gid('building'),Name='Dogwood Craftsman',CompositionType='ELEMENT')
storeys=[create('IfcBuildingStorey',GlobalId=gid('storey'+str(i)),Name=name,CompositionType='ELEMENT',Elevation=e*FT)
         for i,(name,e) in enumerate((('Main',0),('Upper',10.4)))]
for label,parent,kids in [('site',root,[site]),('building',site,[building]),('storeys',building,storeys)]:
    create('IfcRelAggregates',GlobalId=gid('aggregate '+label),RelatingObject=parent,RelatedObjects=kids)
contained=defaultdict(list)
consumed=set()
def shape(parts):
    reps=[]
    for part in parts:
        coords=create('IfcCartesianPointList3D',part['vertices'])
        inds=[tuple(i+1 for i in t) for t in part['faces']]
        reps.append(create('IfcTriangulatedFaceSet',Coordinates=coords,CoordIndex=inds))
    rep=create('IfcShapeRepresentation',body,'Body','Tessellation',reps)
    return create('IfcProductDefinitionShape',Representations=[rep])

def product(type_,name,parts,level=None,**fields):
    ob=create(type_,GlobalId=gid('obj '+name),Name=name,Representation=shape(parts),**fields)
    if level is not None:contained[level].append(ob)
    return ob

def bbox(names):
    vs=[p for n in names for p in mesh[n]['vertices']]
    return tuple((min(v[i] for v in vs)/FT,max(v[i] for v in vs)/FT) for i in range(3))

def box(bounds):
    (x,X),(y,Y),(z,Z)=bounds
    return {'vertices':[(a*FT,b*FT,c*FT) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],
            'faces':[(0,2,1),(0,3,2),(4,5,6),(4,6,7),(0,1,5),(0,5,4),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]}

wall_parts=defaultdict(list)
for n in mesh:
    match=re.match(r'(Exterior wall (\d\d) \d\d) ',n)
    if match:wall_parts[(int(match[2]),match[1])].append(n)
walls={}
for (level,label),parts in wall_parts.items():
    walls[(level,label)]=(product('IfcWall',label,[mesh[n] for n in parts],level),bbox(parts))
    consumed.update(parts)
front={(w['level'],w['openingIndex']):w for w in r['windows']}
checked=[]
for a in p['openings']:
    level,i=a['i'],a['index']
    width_start,width_end,wall_at=(a[k] for k in ('x1','x2','y'))
    across,depth=(1,0) if a.get('axis')=='y' else (0,1)
    exterior_edge=0 if a['side'] in ('front','left') else 1
    matches=[(w,b) for (lev,_),(w,b) in walls.items() if lev==level
        and abs(b[depth][exterior_edge]-wall_at)<.002
        and b[across][0]<=width_start+.002 and b[across][1]>=width_end-.002]
    assert len(matches)==1,(a,matches)
    host,bounds=matches[0]
    tag=f'L{level+1}-opening-{i+1}'
    prefix=f'Plan aperture {level:02} {i:02} '
    parts=[n for n in mesh if n.startswith(prefix)]
    row=front.get((level,i))
    if row:
        assert row['boundsFt'][:3]==[width_start,width_end,wall_at]
        z,Z=row['boundsFt'][3:]
        key=row['id']
        parts.extend(n for n in mesh if n.startswith(('Scheduled window pane '+key+' ',key+' window ')))
    else:
        panel=[n for n in parts if n.endswith(' panel')]
        assert len(panel)==1,(tag,panel)
        (z,Z)=bbox(panel)[2]
    assert parts and z<Z,(tag,parts)
    voidbox=list(bounds)
    voidbox[across]=(width_start,width_end)
    voidbox[2]=(z,Z)
    opening=product('IfcOpeningElement',tag+' rough opening',[box(voidbox)],PredefinedType='OPENING')
    create('IfcRelVoidsElement',GlobalId=gid('void '+tag),RelatingBuildingElement=host,RelatedOpeningElement=opening)
    type_='IfcWindow' if a['kind']=='window' else 'IfcDoor'
    fill=product(type_,tag+' '+a['kind'],[mesh[n] for n in parts],level,
                 OverallWidth=(width_end-width_start)*FT,OverallHeight=(Z-z)*FT,Tag=tag)
    create('IfcRelFillsElement',GlobalId=gid('fill '+tag),RelatingOpeningElement=opening,RelatedBuildingElement=fill)
    checked.append((tag,type_,width_start,width_end,wall_at))
    consumed.update(parts)
for n in sorted(set(mesh)-consumed):
    if n.startswith('Window dressing '):continue
    rooftop=(n.startswith(('Setback peak','Center connector slope','Entry gable roof slope','left recut','right recut')) or n.endswith('gable roof'))
    if n.startswith('Plan slab '):
        level=int(n.split()[2]);type_='IfcSlab'
    else:
        level=1 if bbox([n])[2][0]>=10.4-.002 else 0
        type_='IfcRoof' if rooftop else 'IfcBuildingElementProxy'
    product(type_,n,[mesh[n]],level)
for level,objs in contained.items():
    create('IfcRelContainedInSpatialStructure',GlobalId=gid('contain'+str(level)),RelatedElements=objs,RelatingStructure=storeys[level])
f.write(str(target))
# Reopen the delivered file and validate coordinates and inverse host/fill links.
del f
f=ifcopenshell.open(str(target))
assert len(f.by_type('IfcOpeningElement'))==len(checked)==19
for tag,type_,start,end,wall_at in checked:
    fill,=[e for e in f.by_type(type_) if e.Tag==tag]
    relation,=fill.FillsVoids
    void=relation.RelatingOpeningElement
    hosted,=void.VoidsElements
    assert hosted.RelatingBuildingElement.is_a('IfcWall')
    assert abs(fill.OverallWidth/FT-(end-start))<.00001
    coords=void.Representation.Representations[0].Items[0].Coordinates.CoordList
    a=next(q for q in p['openings'] if f"L{q['i']+1}-opening-{q['index']+1}"==tag)
    axis,at=(1,0) if a.get('axis')=='y' else (0,1)
    edge=min if a['side'] in ('front','left') else max
    near=lambda q,u:abs(q-u)<.00001
    assert near(edge(q[at] for q in coords)/FT,wall_at)
    assert near(min(q[axis] for q in coords)/FT,start) and near(max(q[axis] for q in coords)/FT,end)
print(f"IFC verified: {len(f.by_type('IfcWindow'))} plan-linked windows, "
      f"{len(f.by_type('IfcDoor'))} doors, {len(checked)} wall voids")
