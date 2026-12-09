"""Compile Harpeth's photo-backed awning and brickwork on the joinery replay.

blender -b --python-exit-code 1 --python build_harpeth_front_details.py -- PROFILE SOURCE.glb OUTPUT.glb
"""
import hashlib
import json
from pathlib import Path
import sys
import bpy
from mathutils import Vector

FT=.3048
profile,source,target=map(Path,sys.argv[sys.argv.index('--')+1:])
p=json.loads(profile.read_text())
sha=lambda path:hashlib.sha256(path.read_bytes()).hexdigest()
joinery_receipt=json.loads(source.with_suffix('.joinery-audit.json').read_text())
assert sha(source)==joinery_receipt['meshSha256']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
deps=bpy.context.evaluated_depsgraph_get()
scene=bpy.context.scene

def model(name,points,faces,mat):
    d=bpy.data.meshes.new(name)
    d.from_pydata([[c*FT for c in q] for q in points],[],faces);d.update()
    uv=d.uv_layers.new()
    for loop in d.loops:
        x,y,z=points[loop.vertex_index]
        uv.data[loop.index].uv=(x/3,(y+z)/3)
    o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o)
    o.data.materials.append(mat)

def sheet(name,points,mat):
    model(name,points,[tuple(range(len(points)))],mat)

def box(name,a,b,mat):
    x,y,z=a;X,Y,Z=b
    model(name,[(u,v,w) for w in (z,Z) for u,v in ((x,y),(X,y),(X,Y),(x,Y))],
          [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

a=p['awning']
x,X=a['x']; y,Y=a['frontY'],a['wallY']; z,Z=a['eaveZ'],a['ridgeZ']; inset=a['hipInset']
assert x+inset<X-inset and y<Y and Z>z
removed=[]
portico=p.get('portico')
slate=bpy.data.materials['Harpeth charcoal slate roof']
trim=bpy.data.materials['Harpeth carved cream entrance cornice']
lead=bpy.data.materials['Lead gray standing seam']
for o in tuple(scene.objects):
    if o.name.startswith(('Harpeth entrance deep portico sloping roof',
                           'Harpeth entrance deep portico standing seam',
                           'Harpeth entrance deep portico fascia')):
        removed.append(o.name)
        bpy.data.objects.remove(o,do_unlink=True)
assert len(removed)==10,removed
if portico:
    for o in tuple(scene.objects):
        if o.name.startswith(('Harpeth portico limestone pier','Harpeth portico built limestone beam',
                              'Harpeth portico underside joint','Harpeth portico projecting flat crown',
                              'Harpeth pier crown molding','Harpeth pier base molding','Harpeth recessed entry lanterns')):
            removed.append(o.name)
            bpy.data.objects.remove(o,do_unlink=True)
u,v,w,j=(x,y,z),(X,y,z),(X,Y,z),(x,Y,z)
s,t=(x+inset,Y,Z),(X-inset,Y,Z)
sheet('Awning front slate',[u,v,t,s],slate)
sheet('Awning right hip',[v,w,t],slate)
sheet('Awning left hip',[j,u,s],slate)
below=lambda q,eave=z:(q[0],q[1],eave-.26)
for name,aa,bb in [('Front',u,v),('Right',v,w),('Left',j,u)]:
    sheet('Awning '+name+' fascia',[aa,below(aa),below(bb),bb],trim)
    ao,bo=Vector(aa),Vector(bb)
    shift=Vector((0,-.022,.026)) if name=='Front' else Vector(((.02 if name=='Right' else -.02),0,.026))
    sheet('Awning '+name+' dark drip',[tuple(ao+shift),tuple(ao+shift-Vector((0,0,.12))),
            tuple(bo+shift-Vector((0,0,.12))),tuple(bo+shift)],lead)
sheet('Awning continuous soffit',[below(j),below(w),below(v),below(u)],trim)
sheet('Awning wall flashing',[s,t,(t[0],t[1],Z+.13),(s[0],s[1],Z+.13)],lead)
for i,(q,r) in enumerate(((u,s),(v,t)),1):
    cap=lambda u,v:(u[0]+v,u[1],u[2]+.035)
    sheet('Awning seam hip '+str(i),[cap(q,-.045),cap(q,.045),cap(r,.045),cap(r,-.045)],lead)

if portico:
    masonry=bpy.data.materials['Harpeth ivory painted brick with shallow mineral relief']
    glazing=bpy.data.materials['Glazing • varied sky/interior return']
    stone=bpy.data.materials['Carved limestone return']
    left,right=portico['left'],portico['right']
    front,back=portico['frontY'],portico['wallY']
    a,b,c,d=portico['returnLight']
    h=z-.26
    for side,(L,R) in [('West',left),('East',right)]:
        for tag,A,B,C,D in [('front jamb',front,.855,a,h),('rear jamb',b,.855,back,h),
                             ('sill',a,.855,b,c),('head',a,d,b,h)]:
            box('Portico '+side+' masonry '+tag,(L,A,B),(R,C,D),masonry)
        panelx=(L+R)/2
        box('Portico '+side+' return light',(panelx-.027,a+.10,c+.09),(panelx+.027,b-.10,d-.09),glazing)
        box('Portico '+side+' stone belt',(L-.045,front-.047,.80),(R+.045,back,1.18),stone)
    box('Portico limestone header',(left[0],front-.10,9.36),(right[1],front+.85,h),trim)
    a,b,c,d,e=portico['landing']
    box('Portico full-depth landing',(a,b,0),(c,d,e),stone)
    for n,(A,B,C) in enumerate(portico['treads'],1):
        box('Portico approach tread '+str(n),(a,A,0),(c,B,C),stone)
    c=(left[0]+left[1])/2;d=(right[0]+right[1])/2
    for name,l in [('west',c),('east',d)]:
        box('Portico '+name+' lantern backplate',(l-.16,front-.08,6.01),(l+.16,front,6.94),lead)
        box('Portico '+name+' lantern cage',(l-.18,front-.34,6.11),(l+.18,front-.14,6.86),lead)
        box('Portico '+name+' lantern glass',(l-.116,front-.36,6.18),(l+.116,front-.33,6.78),
            bpy.data.materials['Opal glass lamp'])

b=p['brickPanel']
wall=bpy.data.materials['Harpeth ivory painted brick with shallow mineral relief']
center,y,top=b['centerX'],b['wallY'],b['topZ']
# Decorative recessed brick detail, not a wall penetration or window.
shadow=bpy.data.materials.new('Dark mortar in brick recess')
shadow.diffuse_color=(.072,.078,.072,1)
seats=[]
bpy.context.view_layer.update()
deps=bpy.context.evaluated_depsgraph_get()
for row,offsets in enumerate(b['rows']):
    for col in offsets:
        x=center+col*b['columnStep']; z=top-row*b['rowStep']
        ok,loc,_,_,ob,_=scene.ray_cast(deps,Vector((x,y-.65,z))*FT,Vector((0,1,0)),distance=.9*FT)
        assert ok and ob.name=='Far left low wing front' and abs(loc.y/FT-y)<.004,(row,col)
        dx,dz=b['unitWidth']/2,b['unitHeight']/2
        name=f'Right gable brick checker {row+1} {col+2}'
        box(name+' mortar back',(x-dx,y-.019,z-dz),(x+dx,y+.015,z+dz),shadow)
        for tag,a,c in [('west',(x-dx-.055,y-.073,z-dz-.032),(x-dx,y+.013,z+dz+.032)),
                        ('east',(x+dx,y-.073,z-dz-.032),(x+dx+.055,y+.013,z+dz+.032)),
                        ('head',(x-dx,y-.053,z+dz),(x+dx,y+.013,z+dz+.053)),
                        ('sill',(x-dx,y-.053,z-dz-.053),(x+dx,y+.013,z-dz))]:
            box(name+' brick '+tag,a,c,wall)
        seats.append([name+' mortar back',x,y,z])

bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',export_extras=True,export_texcoords=True,export_normals=True)
checks=[
 ('Awning front slate','Awning Front fascia',u,v),
 ('Awning left hip','Awning Left fascia',j,u),
 ('Awning right hip','Awning Right fascia',v,w),
 ('Awning front slate','Awning left hip',u,s),
 ('Awning front slate','Awning right hip',v,t),
 ('Awning front slate','Awning wall flashing',s,t),
 *[('Awning '+side+' fascia','Awning continuous soffit',below(a),below(b)) for side,a,b in [('Front',u,v),('Right',v,w),('Left',j,u)]]
]
target.with_suffix('.details.json').write_text(json.dumps({
    'baseSha256':sha(source),'modelSha256':sha(target),'joinery':joinery_receipt,
    'portico':portico,'brickSeats':seats,'awningJoins':checks,'removed':removed
},indent=2)+'\n')
