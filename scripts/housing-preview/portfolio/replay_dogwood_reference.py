"""Replay Dogwood's reviewed front details using the shared pane schedule.

blender -b --python-exit-code 1 --python replay_dogwood_reference.py -- PROFILE BASE.glb PLAN.json OUT.glb COORDINATED.json
"""
from hashlib import sha256
from pathlib import Path
import json
import math
import sys
import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_street_joinery import FT, plan_check
from roof_overlay import cover, peak_rules, split
from window_sash_layout import double_hung_layout

profile,base,plan,out,coord=map(Path,sys.argv[sys.argv.index('--')+1:])
p=json.loads(profile.read_text())
sha=lambda f:sha256(f.read_bytes()).hexdigest()
assert sha(base)==p['baseSha256']
catalog=json.loads(plan.read_text())
geometry=json.loads(coord.read_text())['mj01']
assert geometry['revision']=='8'
assert [f['openings'] for f in geometry['floors']]==[f['openings'] for f in catalog['floors']]

def with_plan(row,kind):
    opening=catalog['floors'][row['level']]['openings'][row['openingIndex']]
    assert opening['kind']==kind and opening.get('axis','x')=='x' and not opening.get('rear'), (row,opening)
    return {**row,'boundsFt':[opening[k] for k in ('x1','x2','y')]+row['verticalFt']}

p['windows']=[with_plan(row,'window') for row in p['windows']]
p['entry']=with_plan(p['entry'],'entry')
plan_check(p,catalog)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(base))
scene=bpy.context.scene
scene['coordinatedPlanFingerprint']=geometry['planFingerprint']
# Detailed assemblies replace the old single-panel placeholder. Keep one
# rough-opening record per multipart window for plan/pro forma linkage.
scene['detailedApertures']=json.dumps([dict(floor=r['level'],opening=r['openingIndex'],openingKind='window',
    wallSide='front',min=[x,y,z],max=[X,y+.35,Z])
    for r in p['windows'] for x,X,y,z,Z in [r['boundsFt']]])
def existing(name):return bpy.data.materials[name]
ivory=existing('Ivory painted trim')
stone=existing('Cream coursed limestone')
shingle=existing('Weathered charcoal architectural shingles')
brick=existing('Warm sand wire-cut brick')
walnut=existing('Honey walnut front door')
bronze=existing('Oil-rubbed bronze fixtures')
def setmat(name,rgba,rough,metal=0):
    m=bpy.data.materials.new(name);m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value=(*rgba,1)
    b.inputs['Metallic'].default_value=metal;b.inputs['Roughness'].default_value=rough
    return m
glass=setmat('Dogwood clear low-iron glazing',(.91,.957,.94),.105)
glass_shader=glass.node_tree.nodes.get('Principled BSDF')
glass_shader.inputs['Transmission Weight'].default_value=.96
glass_shader.inputs['IOR'].default_value=1.46
lining=setmat('Dogwood painted window reveal',(.53,.484,.402),.65)
room_shadow=setmat('Dogwood warm interior plaster',(.22,.182,.137),.84)
curtain=setmat('Dogwood unbleached linen',(.63,.55,.435),.88)
gasket=setmat('Dogwood narrow warm-gray glazing gasket',(.24,.21,.174),.68)
shutter=setmat('Dogwood warm stained shutter',(.29,.155,.088),.65)

def solid(name,points,faces,mat):
    d=bpy.data.meshes.new(name)
    d.from_pydata([[q*FT for q in v] for v in points],[],faces);d.update()
    uv=d.uv_layers.new()
    for poly in d.polygons:
        n=poly.normal
        for i in poly.loop_indices:
            x,y,z=points[d.loops[i].vertex_index]
            uv.data[i].uv=((y if abs(n.x)>.65 else x)/5.7,(y if abs(n.z)>.65 else z)/3.4)
    o=bpy.data.objects.new(name,d);scene.collection.objects.link(o);o.data.materials.append(mat)
    return o

def box(name,x,y,z,X,Y,Z,mat):
    return solid(name,[(a,b,c) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],
          [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

def sheet(name,ps,mat):solid(name,ps,[tuple(range(len(ps)))],mat)
def prism(name,xz,y,Y,mat):
    n=len(xz)
    solid(name,[(x,k,z) for k in (y,Y) for x,z in xz],
          [tuple(reversed(range(n))),tuple(range(n,2*n)),
           *[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]],mat)

def timber(name,a,b,y,Y,width):
    ax,az=a; bx,bz=b
    span=math.hypot(bx-ax,bz-az)
    dx,dz=-(bz-az)*width/(2*span),(bx-ax)*width/(2*span)
    prism(name,[(ax+dx,az+dz),(bx+dx,bz+dz),(bx-dx,bz-dz),(ax-dx,az-dz)],y,Y,ivory)

changed=set()
def remove(o):
    changed.add(o.name);bpy.data.objects.remove(o,do_unlink=True)

def world_bounds(objects):
    points=[obj.matrix_world@v.co/FT for obj in objects for v in obj.data.vertices]
    return [(min(v[i] for v in points),max(v[i] for v in points)) for i in range(3)]

def recut_upper_wall(row,key):
    x,X,y,z,Z=row['boundsFt']
    (lo,hi),_,(sill,head)=world_bounds([bpy.data.objects[key+' panel']])
    if max(abs(x-lo),abs(X-hi),abs(z-sill),abs(Z-head))<.001:return
    prefix=f'Exterior wall 01 {row["hostRun"]:02} '
    walls=[o for o in scene.objects if o.name.startswith(prefix)]
    (A,B),(u,v),(j,k)=world_bounds(walls)
    assert A+.20<x<X<B-.20 and abs(y-u)<.001 and j<z<Z<k,(row['id'],row['boundsFt'],(A,B,u,v,j,k))
    material=stone if row['id']=='center-upper' else brick
    for obj in walls:remove(obj)
    for obj in tuple(scene.objects):
        if obj.name.startswith((key+' lintel',key+' projecting sill')):remove(obj)
    for tag,(l,r,low,high) in enumerate(((A,x,j,k),(X,B,j,k),(x,X,j,z),(x,X,Z,k))):
        box(prefix+f'plan recut segment {tag}',l,u,low,r,v,high,material)
    box(key+' lintel',x,y-.060,Z-.13,X,y+.33,Z,stone)
    box(key+' projecting sill',x-.12,y-.20,z-.105,X+.12,y+.31,z+.028,stone)
    shutter_index={'left-upper':0,'garage-upper':2}.get(row['id'])
    if shutter_index is not None:
        for side,a,b in [('left',x-.93,x-.15),('right',X+.15,X+.93)]:
            ob=bpy.data.objects.get(f'Bronze plank shutter {shutter_index} {side}')
            if ob:remove(ob)
            box(f'Bronze plank shutter {shutter_index} {side}',a,y-.12,z,b,y-.015,Z,shutter)

def stage_window_recess(label,x,X,y,z,Z):
    # The frame sits inside a full-depth lined reveal. The backdrop and folded
    # linen are set behind the glazing, where exterior parallax can reveal them.
    a,b=x+.037,X-.037
    for side,u,v in [('left',a,a+.085),('right',b-.085,b)]:
        box(f'{label} window {side} return',u,y+.012,z+.115,v,y+.575,Z-.125,lining)
    box(f'{label} window deep sill',a,y+.014,z+.019,b,y+.66,z+.110,lining)
    box(f'{label} window head lining',a,y+.014,Z-.15,b,y+.64,Z-.061,lining)
    depth=3.45 if label in ('study','center-upper') else 3.05
    box(f'Window dressing {label} interior depth',a-.18,y+depth,z-.12,b+.18,y+depth+.10,Z+.14,room_shadow)
    # Cloth is modeled as a folded surface, not baked behind the glass.
    # A broader center gap avoids reading as an opaque blind.
    width=(b-a)*(.205 if label=='study' else .156)
    for side,u,v,phase in [('left',a+.063,a+.063+width,.39),('right',b-.063-width,b-.063,1.33)]:
        pts=[];faces=[];N=27
        for j in range(N):
            t=j/(N-1)
            pos=u+(v-u)*t
            hem=.045*math.cos(t*math.tau*3+phase)
            Y1=y+.96+.077*math.sin(t*math.tau*3+phase)
            pts.extend([(pos,Y1+.052,z+.13+hem),(pos,Y1,Z-.115)])
            if j:faces.append((2*j-2,2*j,2*j+1,2*j-1))
        solid(f'Window dressing {label} {side} linen',pts,faces,curtain)

panes={}
sash_record={}
for row in p['windows']:
    key=f"Plan aperture {row['level']:02} {row['openingIndex']:02} window"
    if 'hostRun' in row:recut_upper_wall(row,key)
    for o in tuple(scene.objects):
        if o.name.startswith((key+' panel',key+' vertical muntin',key+' recessed jamb')):remove(o)
    x,X,y,z,Z=row['boundsFt']
    stage_window_recess(row['id'],x,X,y,z,Z)
    detail=[x+.035,X-.035,y+.043,z+.068,Z-.136]
    frames,tiles,sashes=double_hung_layout(detail,row['doubleHungUnits'])
    sash_record[row['id']]={label:[] for label in sashes}
    for label,rect in frames:
        box(f'{row["id"]} window {label}',*rect,ivory)
    for n,sash,(a,c,d,b,C,e) in tiles:
        name=f'Scheduled window pane {row["id"]} {n}'
        c+=.044; C+=.044
        # Seat dielectric glass into the frame. A thin perimeter gasket gives
        # the individual panes a real optical edge without crossing sightlines.
        for side,(l,r,z0,z1) in [('left',(a,a+.012,d,e)),('right',(b-.012,b,d,e)),
                                 ('head',(a+.012,b-.012,e-.012,e)),('sill',(a+.012,b-.012,d,d+.012))]:
            box(f'{row["id"]} window {n} {side} gasket',l,c-.015,z0,r,c-.001,z1,gasket)
        pane=box(name,a,c,d,b,C,e,glass)
        pane['catalogOpeningId']=f"L{row['level']+1}-opening-{row['openingIndex']+1}"
        pane['sashId']=sash
        sash_record[row['id']][sash].append(name)
        panes[name]=[(a+b)/2,c,(d+e)/2]

    rise=row.get('archRiseFt',0)
    if rise:
        half=(X-x)/2
        mid=(x+X)/2
        def head(q):return Z+rise*max(0,1-((q-mid)/half)**2)
        steps=math.ceil((X-x)/.25)
        for j in range(steps):
            a=x+(X-x)*j/steps+.009
            b=x+(X-x)*(j+1)/steps-.009
            A,B=head(a),head(b)
            prism(f'{row["id"]} brick arch segment {j}',[(a,A),(b,B),(b+.027,B+.235),(a-.027,A+.235)],
                  y-.095,y-.012,brick)

for o in tuple(scene.objects):
    if o.name.startswith(('Exterior wall 01 06 ','Exterior wall 00 06 ')):
        changed.add(o.name);o.data.materials[0]=stone
    if o.name.startswith('Bronze plank shutter '):
        changed.add(o.name);o.data.materials[0]=shutter
    if o.name in ('Recessed entry limestone canopy','Garage brow canopy') or o.name.startswith(
            ('Limestone porch column 2','Limestone porch column 3','Porch column base 2','Porch column base 3',
             'Porch square cap 2','Porch square cap 3','Wrought entry lantern 0','Wrought entry lantern 1')):
        remove(o)
cladding=p['cladding']
def corner(x,y,direction,long,short,z,Z,name,mat,offset):
    # Plan polygon for one L-shaped brick / corner bed. Both exterior faces
    # share their edge, even when the structural host walls are separate.
    profile=[(-offset,-offset),(long,-offset),(long,.085),(.085,.085),
             (.085,short),(-offset,short)]
    points=[(x+direction*a,y+b,c) for c in (z,Z) for a,b in profile]
    n=len(profile)
    faces=[tuple(reversed(range(n))),tuple(range(n,n*2)),
           *[(j,(j+1)%n,(j+1)%n+n,j+n) for j in range(n)]]
    if direction<0:faces=[tuple(reversed(f)) for f in faces]
    solid(name,points,faces,mat)

module=cladding['brickModuleFt']
course,stretch,head,gap=(module[k] for k in ('course','stretcher','header','reveal'))
corner_probes=[]
joint=setmat('Dogwood warm sand bedding mortar',(.34,.263,.196),.87)
for name,x,y,direction,lo,hi in cladding['brickCorners']:
    corner(x,y,direction,stretch,stretch,lo,hi,'Brick corner bed '+name,joint,.028)
    for j in range(math.floor(lo/course),math.ceil(hi/course)):
        a,b=max(lo,j*course+gap/2),min(hi,(j+1)*course-gap/2)
        if b-a<.025:continue
        L,R=(stretch,head) if j%2==0 else (head,stretch)
        corner(x,y,direction,L,R,a,b,f'Bonded brick corner {name} course {j:02}',brick,.047)
    n=math.floor((lo+.80)/course)+1
    z=(n+.5)*course
    corner_probes.append([name,x,y,direction,z])
scn=cladding['stoneCenter']
a,b=scn['x'];wall=scn['wallY'];end=scn['returnFt']
for name,x,d in [('west',a,-1),('east',b,1)]:
    u,v=sorted((x,x+d*.052))
    # The transition follows the actual inside corner and stops at the upper
    # soffit line. It doesn't spread into the brick faces of either wing.
    box('Center stone window-bay '+name+' return',u,wall-end,0,v,wall+.064,scn['topZ'],stone)

# Recessed wood paneling and the two sectional car doors are sill-aligned, not decals.
for level in range(3):
    for col in range(2):
        x=15.53+col*1.64;z=.48+level*2.52
        box('Walnut entry raised panel',x,2.231,z,x+1.41,2.30,z+2.10,walnut)
for x,X in ((22.5,31.2),(33.75,42.45)):
    for r in range(4):
        for c in range(2):
            a=x+.27+c*(X-x-.54)/2; b=a+(X-x-.54)/2
            z=.44+r*1.60
            box('Garage door raised panel',a+.13,.184,z,b-.13,.29,z+1.00,existing('Ivory carriage garage paint'))

joins=[]
for g in p['gableRakes']:
    key=g['id'];A,B,C=map(tuple,g['outer'])
    def lower(a):return (a[0],a[1],a[2]-.24)
    def wall(a):
        # Stop past the wall-plane datum. The rake tail extends beyond the end wall.
        return (a[0],g['wallY']+.01,a[2]-.24)
    for i,(a,b) in enumerate(((A,B),(B,C)),1):
        n=f'{key} gable rake {i}';f=f'{key} gable soffit {i}'
        sheet(n,[a,lower(a),lower(b),b],ivory)
        sheet(f,[lower(a),wall(a),wall(b),lower(b)],ivory)
        skin=f'{key} recut inner roof plane' if (key,i) in (('left',2),('right',1)) else g['roof']
        joins.extend([(skin,n,a,b),(n,f,lower(a),lower(b))])
    f=bpy.data.objects[g['face']]
    changed.add(f.name);f.data.materials[0]=brick
    # Dress the roof triangle on the same face and UV grid as the brick wall.
    # A millimetre of offset clears the original nearly coplanar corner.
    mesh_points=[tuple(f.matrix_world@v.co/FT) for v in f.data.vertices]
    forward=[v for v in mesh_points if abs(v[1]-g['wallY'])<.001]
    lo,hi=min(v[0] for v in forward),max(v[0] for v in forward)
    crest=max(forward,key=lambda v:v[2])
    z=min(v[2] for v in forward)-.024
    sheet(key+' continuous brick gable face',
          [(lo,g['wallY']-.012,z),(hi,g['wallY']-.012,z),(crest[0],g['wallY']-.012,crest[2])],brick)
    mid=B[0]; crossz=A[2]+(B[2]-A[2])*.62
    half=(B[0]-A[0])*.32
    nose=A[1]+.13; tail=g['wallY']+.02
    top=(mid,B[2]-.56);left=(mid-half,crossz);right=(mid+half,crossz)
    timber(key+' timber tie',left,right,nose,tail,.21)
    timber(key+' timber kingpost',(mid,crossz),top,nose,tail,.21)
    timber(key+' timber left diagonal',(mid,crossz),(mid-half*.56,(crossz+top[1])/2),nose,tail,.17)
    timber(key+' timber right diagonal',(mid,crossz),(mid+half*.56,(crossz+top[1])/2),nose,tail,.17)

# The reference has a transverse roof between the two dominant front gables,
# not a third street-facing triangle. Solve both valley lines against the
# original inward roof slopes, and recut only those top planes.
connector=p['ridgeConnector']
ys,zs=connector['y'],connector['z']
rakes=p['gableRakes']
boundaries=[(rakes[0]['outer'][1],rakes[0]['outer'][2]),
            (rakes[1]['outer'][1],rakes[1]['outer'][0])]
def intersection(pair,z):
    a,b=pair
    return a[0]+(b[0]-a[0])*(z-a[2])/(b[2]-a[2])
sections=[[(intersection(pair,z),y,z) for y,z in zip(ys,zs)] for pair in boundaries]
for i,g in enumerate(rakes):
    n=g['roof']
    ob=bpy.data.objects[n]
    changed.add(n)
    a,b=boundaries[i]
    lo,hi=sorted((a[0],b[0]))
    def face_point(v):
        x,y,z=(ob.matrix_world@v.co)/FT
        return lo-.001<x<hi+.001 and abs(x-intersection((a,b),z))<.001
    bm=bmesh.new();bm.from_mesh(ob.data)
    old=[f for f in bm.faces if all(face_point(v) for v in f.verts)]
    assert len(old)==2,(n,len(old))
    bmesh.ops.delete(bm,geom=old,context='FACES')
    bm.to_mesh(ob.data);bm.free();ob.data.update()
    stations=[a,*[(a[0],y,a[2]) for y in ys]]
    edges=[b,*sections[i]]
    surf=f'{g["id"]} recut inner roof plane'
    ps=[];faces=[]
    for t in range(3):
        quad=[stations[t],edges[t],edges[t+1],stations[t+1]]
        if i==1:quad=list(reversed(quad))
        off=len(ps);ps.extend(quad);faces.append(tuple(range(off,off+4)))
    solid(surf,ps,faces,shingle)
for ob in tuple(scene.objects):
    if ob.name.startswith(('Set-back entry gable','Prominent left bedroom gable eave gutter 1',
                           'Prominent left bedroom gable heel drop 1','Prominent left bedroom gable shoe 1',
                           'Garage-wing main gable eave gutter 0','Garage-wing main gable heel drop 0',
                           'Garage-wing main gable shoe 0')):
        remove(ob)
for j in range(2):
    a,b=sections[0][j:j+2]; c,d=sections[1][j:j+2]
    n=f'Center connector slope {j+1}'
    sheet(n,[a,c,d,b],shingle)
    joins.extend([('left recut inner roof plane',n,a,b),('right recut inner roof plane',n,c,d)])
joins.append(('Center connector slope 1','Center connector slope 2',sections[0][1],sections[1][1]))
a,b=sections[0][0],sections[1][0]
c,d=((v[0],v[1],v[2]-connector['fasciaDrop']) for v in (a,b))
sheet('Center connector front fascia',[a,c,d,b],ivory)
sheet('Center connector returned soffit',[c,(c[0],connector['wallY'],c[2]),
                                          (d[0],connector['wallY'],d[2]),d],ivory)
joins.extend([('Center connector slope 1','Center connector front fascia',a,b),
              ('Center connector front fascia','Center connector returned soffit',c,d)])

# Overlay the secondary, shingled peak on the left-hand roof. The existing
# surfaces and the raised patch share exact cut lines, rather than stacking
# two textured roof planes in the same space.
peak=p['setbackPeak']
specs=[peak_rules(peak,k) for k in (-1,1)]
cap_front=[]
overlay_seams=[]
peak_points=[]
changed_roofs={rakes[0]['roof'],'left recut inner roof plane',
               'Center connector slope 1','Center connector slope 2'}
for name in sorted(changed_roofs):
    ob=bpy.data.objects[name]
    posed=[tuple(ob.matrix_world@v.co/FT) for v in ob.data.vertices]
    old_polys=[]; pieces=[[],[]]
    for face in ob.data.polygons:
        points=[posed[i] for i in face.vertices]
        if name==rakes[0]['roof'] and not all(
          abs(z-(29.89+(x-6.6)*9.21/7.17))<.001
          for x,y,z in points
        ):
            old_polys.append(points);continue
        kept=[points]
        for k,(height,tests) in enumerate(specs):
            new=[]
            for poly in kept:
                outside,above=cover(poly,tests)
                new.extend(outside)
                if above:
                    raised=[(x,y,height((x,y,z))) for x,y,z in above]
                    pieces[k].append(raised);peak_points.extend(raised)
                    side=('west','east')[k]
                    for u,v in zip(above,above[1:]+above[:1]):
                        if abs(height(u)-u[2])<.0001 and abs(height(v)-v[2])<.0001 and math.dist(u,v)>.01:
                            overlay_seams.append((name,f'Setback peak {side} above {name}',u,v))
                    for a,b in zip(above,above[1:]+above[:1]):
                        if abs(a[1]-peak['frontY'])<.0001 and abs(b[1]-peak['frontY'])<.0001 and abs(a[0]-b[0])>.001:
                            cap_front.append((a,b,height(a),height(b)))
            kept=new
        old_polys.extend(kept)
    remove(ob)
    def panels(label,faces):
        points=[];idx=[]
        for poly in faces:
            idx.append(tuple(range(len(points),len(points)+len(poly))));points.extend(poly)
        if points:solid(label,points,idx,shingle)
    panels(name,old_polys)
    for side,faces in zip(('west','east'),pieces):
        panels(f'Setback peak {side} above {name}',faces)
assert cap_front and max(z for x,y,z in peak_points)>peak['peakZ']-.001
gableshingle=setmat('Dogwood cedar-shake gable backing',(.56,.49,.377),.82)
shake=[setmat('Dogwood cedar shake '+str(i),(.60+d,.537+d,.422+d),.82)
       for i,d in enumerate((-.028,-.012,.004,.017))]

for n,(a,b,u,v) in enumerate(cap_front):
    x,y,z=a;X,_,Z=b
    f=peak['rakeDepth']
    old=min(z,u-.01);end=min(Z,v-.01)
    front=[(x,0,old),(X,0,end),(X,0,v),(x,0,u)]
    prism(f'Setback peak shingled front {n}',[(q[0],q[2]) for q in front],y,y+.085,gableshingle)
    # Clip each staggered shake course to the front gable cut polygon.
    for k in range(math.floor(min(old,end)/.41), math.ceil(max(u,v)/.41)):
        course_floor=k*.41
        shift=(k%2)*.29
        for j in range(math.floor((min(x,X)-shift)/.58),math.ceil((max(x,X)-shift)/.58)):
            left=j*.58+shift
            panel=front
            for rule in (lambda P:P[0]-left-.012,lambda P:left+.57-P[0],
                         lambda P:P[2]-course_floor-.016,lambda P:course_floor+.408-P[2]):
                panel,_=split(panel,rule)
                if not panel:break
            if len(panel)>2:
                prism(f'Setback peak shake {n}-{k}-{j}',[(q[0],q[2]) for q in panel],
                      y-.022,y+.006,shake[(k*7+j*3)%4])
    timber(f'Setback peak white rake {n}',(x,u-.075),(X,v-.075),y-.04,y+.04,.15)
box('Setback peak vent casing',peak['ridgeX']-.27,peak['frontY']-.052,28.6,
    peak['ridgeX']+.27,peak['frontY']+.022,30.06,ivory)
box('Setback peak vent inset',peak['ridgeX']-.184,peak['frontY']-.065,28.73,
    peak['ridgeX']+.184,peak['frontY']-.044,29.91,bronze)
for i in range(5):
    h=28.83+i*.22
    box('Setback peak vent slat',peak['ridgeX']-.185,peak['frontY']-.071,h,
        peak['ridgeX']+.185,peak['frontY']-.060,h+.05,ivory)

def exposed_intervals(a,b):
    cuts={0.,1.}
    for _,tests in specs:
        for fn in tests:
            u,v=fn(a),fn(b)
            if u*v<0:cuts.add(u/(u-v))
    cuts=sorted(cuts)
    def at(t):return tuple(x+(y-x)*t for x,y in zip(a,b))
    for l,r in zip(cuts,cuts[1:]):
        if r-l<.0001:continue
        m=at((l+r)/2)
        covered=next((i for i,(_,rules) in enumerate(specs)
            if all(rule(m)>=-.00001 for rule in rules) and rules[-1](m)>.00001),None)
        yield at(l),at(r),covered

adjusted=[]
for a,b,x,y in joins:
    if not (a in changed_roofs or b in changed_roofs):
        adjusted.append((a,b,x,y));continue
    for u,v,k in exposed_intervals(x,y):
        if k is None:adjusted.append((a,b,u,v))
        elif a in changed_roofs and b in changed_roofs:
            s=('west','east')[k]
            adjusted.append((f'Setback peak {s} above {a}',f'Setback peak {s} above {b}',u,v))
            # Both roof sheets rise to the same height along this seam.
            def raise_(w):return w[0],w[1],specs[k][0](w)
            adjusted[-1]=(adjusted[-1][0],adjusted[-1][1],raise_(u),raise_(v))
joins=adjusted+overlay_seams

# Cover exposed slab edges with the reference's masonry belt and porch fascia,
# keeping their back faces against the current wall and canopy.
box('Garage brick belt course',22.06,-.058,10.13,42.94,.072,10.54,brick)
box('Study canopy pale fascia',-.12,-4.21,8.98,13.17,-3.945,9.23,ivory)

q=p['portal']
x,M,X,y,f,Y,z,P=(q[k] for k in ('left','center','right','noseY','faceY','wallY','eaveZ','peakZ'))
a,b,c=(x,y,z),(M,y,P),(X,y,z)
aa,bb,cc=(x,Y,z),(M,Y,P),(X,Y,z)
portal_names=[]
for i,(A,B,C,D) in enumerate(((a,b,bb,aa),(b,c,cc,bb)),1):
    n=f'Entry gable roof slope {i}'; f0=f'Entry gable fascia {i}';s=f'Entry gable soffit {i}'
    sheet(n,[A,B,C,D],shingle)
    low=lambda u:(u[0],u[1],u[2]-.23)
    seat=lambda u:(u[0],f,u[2]-.23)
    sheet(f0,[A,low(A),low(B),B],ivory)
    sheet(s,[low(A),seat(A),seat(B),low(B)],ivory)
    joins.extend([(n,f0,A,B),(f0,s,low(A),low(B))])
    portal_names.append(n)
joins.append((*portal_names,b,bb))
x1,x2=M-q['openingWidth']/2,M+q['openingWidth']/2
spring,top=q['springZ'],q['crownZ']
for s,L,R in [('west',x,x1),('east',x2,X)]:
    box('Entry stone '+s+' full depth pier',L,f,0,R,Y,z-.22,stone)
# Mesh the arch as rings so the recess has real curved wall returns.
samples=[]
for i in range(13):
    u=x1+(x2-x1)*i/12
    h=spring+(top-spring)*math.sqrt(max(0,1-((u-M)/((x2-x1)/2))**2))
    samples.append((u,h))
for i,((m,h),(n,j)) in enumerate(zip(samples,samples[1:])):
    prism(f'Entry stone arch web {i}',[(m,h),(n,j),(n,z-.22),(m,z-.22)],f,f+.67,stone)
prism('Entry stone front gable',[(x,z-.23),(X,z-.23),(M,P-.23)],f,f+.61,stone)
box('Entry landing dressed threshold',x1,-5.8,-.15,x2,Y,.025,stone)
for X0 in (x1-.45,x2+.45):
    box('Portal bronze sconce',X0-.087,f-.19,5.8,X0+.087,f+.04,6.67,bronze)

bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_normals=True,export_texcoords=True,export_extras=True)
out.with_suffix('.reference.json').write_text(json.dumps({'meshSha256':sha(out),'baseSha256':sha(base),'planSha256':sha(plan),
    'referenceSha256':p['referenceSha256'],'windows':p['windows'],'paneProbes':panes,'sashRecord':sash_record,'cornerProbes':corner_probes,'joins':joins,'setbackPeak':peak,'gableRakes':p['gableRakes'],'portal':p['portal'],'touched':sorted(changed)},indent=2)+'\n')
