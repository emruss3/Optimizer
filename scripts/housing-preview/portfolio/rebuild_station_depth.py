"""Build Station Creek revision 3 from the exact revision 2 lot placement model.

blender -b -t 2 --python-exit-code 1 -P rebuild_station_depth.py -- PLACEMENT_DIR
All authoring dimensions are feet, and the original garage and entry datum are kept.
"""
import pathlib
import sys

import bmesh
import bpy
from mathutils import Vector

FT = .3048
root = pathlib.Path(sys.argv[sys.argv.index('--')+1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'ga02-v2.glb'))
original_names = set(bpy.data.objects.keys())

def mat(name, rgb, roughness, metallic=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    bs=m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value=(*rgb,1)
    bs.inputs['Roughness'].default_value=roughness
    bs.inputs['Metallic'].default_value=metallic
    return m

def mesh(name, verts, faces, material):
    m=bpy.data.meshes.new(name)
    m.from_pydata([(x*FT,y*FT,z*FT) for x,y,z in verts],[],faces)
    m.update()
    o=bpy.data.objects.new(name,m)
    bpy.context.collection.objects.link(o)
    m.materials.append(material)
    return o

def box(name, ext, material):
    x,y,z,X,Y,Z=ext
    if x>=X or y>=Y or z>=Z:
        return
    return mesh(name, [(a,b,c) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],
        [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],material)

def strip(obj, predicate):
    bm=bmesh.new()
    bm.from_mesh(obj.data)
    dead=[f for f in bm.faces if predicate([(obj.matrix_world@v.co)/FT for v in f.verts])]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    bm.to_mesh(obj.data)
    obj.data.update()
    bm.free()

def quad(name,a,b,y,Y,thick,material):
    x,z=a
    X,Z=b
    return mesh(name, [(p,q,r+t) for t in (-thick,0) for p,q,r in
      [(x,y,z),(X,y,Z),(X,Y,Z),(x,Y,z)]],
      [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],material)

def on_slope(x, a, b):
    return a[1]+(x-a[0])*(b[1]-a[1])/(b[0]-a[0])

laps = [mat('Station v3 warm mineral clapboard '+str(i),
             (r,r*.991,r*.951),.81) for i,r in enumerate((.49,.505,.515,.526))]
bay = mat('Station v3 shaded stone beige board and batten',(.36,.326,.265),.79)
bayline = mat('Station v3 narrow raised vertical battens',(.405,.37,.304),.73)
trim = mat('Station v3 relieved off-white frames',(.69,.674,.632),.52)
shadow = mat('Station v3 gasket and glazing shadow',(.057,.052,.045),.88)
glaze = mat('Station v3 neutral reflective insulated glazing',(.102,.159,.186),.18,.24)
glaze_hi = mat('Station v3 sky card upper pane',(.15,.208,.244),.21,.2)
roof = mat('Station v3 charcoal roof planes and end step',(.055,.059,.061),.88)
seam = mat('Station v3 standing seam porch and bay roof',(.071,.078,.082),.54,.25)
sill = mat('Station v3 projecting cast stone nosing',(.53,.501,.448),.73)

# Remove only the old center feature and trim over its street side.
bpy.data.objects.remove(bpy.data.objects['Projecting upper central window fin front'],do_unlink=True)
front_trim=bpy.data.objects['Integrated first floor and garage front frame mullion']
front_windows=bpy.data.objects['Integrated first floor and garage left window glazing']
for obj in [front_trim,front_windows,
            bpy.data.objects['Inset upper reveal and header shadow'],
            bpy.data.objects['Integrated first floor and garage front garage horizontal seams']]:
    strip(obj, lambda p: all(8.9<v.x<19.6 and v.y<-.15 and v.z>10.8 for v in p))
strip(bpy.data.objects['Main shared second-story body slope'],lambda p:
      all(9.15<=v.x<=19.55 and -.0>v.y and 20.31<v.z<20.85 for v in p)
      or all(9.15<=v.x<=19.55 and -1.60<v.y<.29 and 20.31<v.z<20.85 for v in p))

# Two real upper setbacks: the right side is 21 in ahead of the left wall, with a
# full roof plate to the ridge, and the center loft face has a 32 in cantilever.
a=(16.8,29.50)
b=(34.23,20.45)
quad('Right eave forward roof slab and fascia carrier',a,b,-2.37,-.48,.226,roof)
quad('Right oblique rake with physical fascia',a,b,-2.48,-2.30,.33,trim)
mesh('Roof step cheek insulated and clad',[(16.81,-2.11,20.42),(16.81,-.63,20.42),
      (16.81,-.63,29.27),(16.81,-2.11,29.27)],[(0,1,2,3)],laps[2])

right_win=(25.30,28.94,12.55,18.31)
loft_win=(12.55,16.48,12.77,18.39)
right_face=-1.75
loft_face=-2.65

def detailed_window(name,x,X,z,Z,y):
    for tx in (x,X-.15):
        box(name+' jamb liner',(tx,y-.045,z,tx+.15,y+.45,Z),trim)
    for tz in (z,Z-.145):
        box(name+' head or stool liner',(x+.15,y-.045,tz,X-.15,y+.45,tz+.145),trim)
    for tx in (x-.11,X):
        box(name+' raised casing',(tx,y-.14,z-.09,tx+.11,y+.012,Z+.1),trim)
    for tz in (z-.09,Z):
        box(name+' raised head or sill casing',(x,y-.14,tz,X,y+.022,tz+.1),trim)
    box(name+' shadow gap',(x+.13,y+.30,z+.15,X-.13,y+.45,Z-.15),shadow)
    box(name+' insulated lower sash',(x+.19,y+.29,z+.20,X-.19,y+.32,(z+Z)/2),glaze)
    box(name+' insulated upper sash',(x+.19,y+.29,(z+Z)/2,X-.19,y+.32,Z-.19),glaze_hi)
    box(name+' meeting rail',(x+.16,y+.212,(z+Z)/2-.045,X-.16,y+.31,(z+Z)/2+.045),trim)
    box(name+' sloped cast nosing',(x-.19,y-.27,z-.13,X+.19,y+.31,z-.03),sill)

def lap_range(name, x, X, crown, y, opening=None):
    base=11.06
    z=base
    i=0
    while z<max(crown(x),crown(X))-.005:
        Z=z+.37
        cuts=[x,X]
        if opening and z<opening[3] and Z>opening[2]:
            cuts=[x,opening[0],opening[1],X]
        for left,right in zip(cuts,cuts[1:]):
            if right<=left:
                continue
            spans=[(z,Z)]
            if opening and left==opening[0] and right==opening[1]:
                spans=[(z,min(Z,opening[2])),(max(z,opening[3]),Z)]
            for floor,top in spans:
                hi=min(top,crown(left))
                HI=min(top,crown(right))
                floorL=min(floor,hi)
                floorR=min(floor,HI)
                if hi-floorL<.001 and HI-floorR<.001:
                    continue
                # Finite siding overlap, not a painted horizontal rule.
                mesh(name,[(left,y-.04,floorL),(right,y-.04,floorR),(right,y,HI),(left,y,hi)],
                     [(0,1,2,3)],laps[i%len(laps)])
        z=Z-.028
        i+=1

lap_range('Projected right horizontal lap courses',19.6,33.6,
          lambda x:on_slope(x,a,b)-.21,right_face,right_win)
lap_range('Upper ridge step face behind feature',16.8,19.6,
          lambda x:on_slope(x,a,b)-.19,right_face)
box('Right corner vertical painted termination',(33.51,right_face-.04,11.03,33.64,.02,20.62),trim)
box('Right projecting soffit lower return',(19.6,right_face,10.96,33.62,.12,11.12),laps[0])
# Turn the new siding around the right garage wing instead of leaving an open seam.
for i in range(25):
    z=11.08+i*.371
    box('Right return clapboard course',(33.59,right_face,z,33.635,.23,min(20.72,z+.38)),laps[i%len(laps)])
detailed_window(
    'Projected right bedroom opening',right_win[0],right_win[1],right_win[2],right_win[3],right_face)

x,X=11.2,19.6
for l,r,z,Z in [(x,loft_win[0],11.1,20.48),(loft_win[1],X,11.1,20.48),
                (loft_win[0],loft_win[1],11.1,loft_win[2]),(loft_win[0],loft_win[1],loft_win[3],20.48)]:
    box('Cantilevered loft vertical panel',(l,loft_face,z,r,loft_face+.24,Z),bay)
k=x+.12
while k<X-.10:
    z,Z=11.14,20.48
    spans=[(z,Z)] if k<loft_win[0]-.03 or k>loft_win[1]+.03 else [(z,loft_win[2]-.09),(loft_win[3]+.09,Z)]
    for L,H in spans:
        box('Cantilevered loft real batten',(k-.023,loft_face-.046,L,k+.023,loft_face+.01,H),bayline)
    k+=.386
for tx,TX in [(x-.045,x+.12),(X-.12,X+.045)]:
    box('Cantilevered loft shaded side cheek',(tx,loft_face-.035,11.13,TX,.11,20.52),bay)
    # Raised battens continue into view around the full cheek.
    for i in range(1,7):
        y=loft_face+i*.40
        box('Cantilever return real batten',(tx-.035,y,11.19,TX+.035,y+.042,20.27),bayline)
box('Cantilevered loft sill band',(x-.14,loft_face-.17,11.00,X+.14,.14,11.20),trim)
box('Cantilevered loft underside',(x,loft_face-.06,10.99,X,.12,11.09),shadow)
detailed_window('Cantilevered loft opening',loft_win[0],loft_win[1],loft_win[2],loft_win[3],loft_face)
mesh('Cantilever canopy with actual eave pitch',
     [(x-.28,-3.02,20.52),(X+.31,-3.02,20.52),(X+.31,.72,21.55),(x-.28,.72,21.55),
      (x-.28,-3.02,20.72),(X+.31,-3.02,20.72),(X+.31,.72,21.75),(x-.28,.72,21.75)],
     [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],seam)
box('Loft canopy fascia',(x-.31,-3.08,20.47,X+.34,-2.93,20.75),trim)

# Real porch rakes, seam ribs, soffit and supports visible from the matching left
# oblique angle. The old slab, thresholds, and patio remain at their fit datum.
for i in range(1,14):
    x=.14+i*.726
    mesh('Porch standing-seam projecting rib',[(x,-5.88,9.441),(x+.045,-5.88,9.441),
         (x+.045,.02,10.18),(x,.02,10.18),(x,-5.88,9.501),(x+.045,-5.88,9.501),
         (x+.045,.02,10.24),(x,.02,10.24)],[(0,1,5,4),(4,5,6,7),(3,7,6,2),
         (1,2,6,5),(0,4,7,3),(0,3,2,1)],seam)
box('Porch full-width shadow carrier and bright fascia',(.045,-5.99,9.13,10.46,-5.83,9.45),trim)
for x in (.58,9.57):
    box('Porch casing box plinth',(x-.20,-5.55,.43,x+.23,-5.07,.92),sill)
    box('Porch flared head profile',(x-.16,-5.52,8.80,x+.19,-5.10,9.18),trim)
box('Porch landing real nosing',(.47,-5.60,.45,10.05,-5.40,.59),sill)

# Fast mesh checks before export, based on geometry and not on image analysis.
bpy.context.view_layer.update()
def yfront(n):
    obj=bpy.data.objects[n]
    return min((obj.matrix_world@v.co).y/FT for v in obj.data.vertices)
assert yfront('Loft canopy fascia') < -3.0
assert yfront('Right oblique rake with physical fascia') < -2.4
assert yfront('Cantilevered loft opening insulated lower sash') > loft_face+.27
assert abs(yfront('Integrated first floor and garage front garage face')-(-.045))<.015
p=[o.matrix_world@v.co for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
bounds=[[round(f(q[i] for q in p)/FT,4) for i in range(3)] for f in (min,max)]
print('Station Creek v3 bounds',bounds,flush=True)
# Keep the added siding courses, sash, and trim from becoming hundreds of
# separate draws on a multi-lot site. Preserve provenance by material name.
from collections import defaultdict
groups=defaultdict(list)
for obj in bpy.context.scene.objects:
    if obj.type=='MESH' and obj.name not in original_names:
        groups[obj.data.materials[0].name].append(obj)
for label, objects in groups.items():
    if len(objects)<=1:
        continue
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.object.join()
    bpy.context.object.name=label+' batched geometry'
bpy.ops.export_scene.gltf(filepath=str(root/'ga02-v3.glb'),export_format='GLB',
                          export_texcoords=True,export_normals=True)
