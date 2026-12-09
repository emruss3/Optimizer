"""Lockwood application of the reviewed pane-grid and roof-joint pipeline."""
import bmesh
import bpy
from hashlib import sha256
import json
from mathutils import Vector
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_street_joinery import FT, pane_bounds, plan_check

profile, source, plan, out=map(Path,sys.argv[sys.argv.index('--')+1:])
p=json.loads(profile.read_text())
sha=lambda q:sha256(q.read_bytes()).hexdigest()
assert sha(source)==p['sourceSha256']
plan_check({**p,'windows':[w for w in p['windows'] if w['level'] is not None]},json.loads(plan.read_text()))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
scene=bpy.context.scene
wall=bpy.data.objects['Left living gable front']
glass=bpy.data.objects['Left living gable front window glazing']
frame=bpy.data.objects['Left living gable front frame mullion']
masonry=wall.data.materials[0]
dark=bpy.data.materials['Lockwood graphite metalwork • fine guard and front frames']
glazing=bpy.data.materials.new('Lockwood neutral reflective glazing')
glazing.use_nodes=True
bs=glazing.node_tree.nodes.get('Principled BSDF')
bs.inputs['Base Color'].default_value=(.052,.087,.103,1)
bs.inputs['Roughness'].default_value=.22
bs.inputs['Metallic'].default_value=.24
bs.inputs['Transmission Weight'].default_value=.22
connector=bpy.data.objects['Shadowed left connector front']
connector.data.materials[0]=masonry
roof=bpy.data.materials['roof']
trim=bpy.data.materials['Lockwood warm ivory architectural sills']
lead=bpy.data.materials["Lead gray standing seam"]

changed={wall.name,glass.name,frame.name,connector.name}
def wipe(obj,test):
    bm=bmesh.new();bm.from_mesh(obj.data)
    pts={v:obj.matrix_world@v.co/FT for v in bm.verts}
    faces=[f for f in bm.faces if all(test(*pts[v]) for v in f.verts)]
    bmesh.ops.delete(bm,geom=faces,context='FACES')
    bm.to_mesh(obj.data);bm.free();obj.data.update()

def mesh(name,coords,faces,mat):
    d=bpy.data.meshes.new(name)
    d.from_pydata([tuple(c*FT for c in v) for v in coords],[],faces);d.update()
    layer=d.uv_layers.new()
    for loop in d.loops:
        x,y,z=coords[loop.vertex_index]
        layer.data[loop.index].uv=((x+.3*y)/5,(y+z)/5)
    o=bpy.data.objects.new(name,d);scene.collection.objects.link(o);o.data.materials.append(mat)

def sheet(name,pts,mat):mesh(name,pts,[tuple(range(len(pts)))],mat)

def box(name,x,X,y,Y,z,Z,mat):
    mesh(name,[(a,b,c) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],
         [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

def cut(rect):
    x,X,y,z,Z=rect
    B=bmesh.new();B.from_mesh(wall.data)
    inv=wall.matrix_world.inverted()
    for axis,coord in [(0,x),(0,X),(2,z),(2,Z)]:
        normal=Vector(tuple(float(axis==i) for i in range(3)))
        point=normal*coord*FT
        # Split the plumb facade panels only; the roof and other walls are untouched.
        pts={v:wall.matrix_world@v.co/FT for v in B.verts}
        faces=[f for f in B.faces if all(y-.34<pts[v].y<y+.34 for v in f.verts)
               and max(pts[v][axis] for v in f.verts)>coord+.0001
               and min(pts[v][axis] for v in f.verts)<coord-.0001]
        geom=set(faces)|{e for f in faces for e in f.edges}|{v for f in faces for v in f.verts}
        bmesh.ops.bisect_plane(B,geom=list(geom),dist=.000001,plane_co=inv@point,
                plane_no=(wall.matrix_world.to_3x3().transposed()@normal).normalized())
    B.to_mesh(wall.data);B.free();wall.data.update()
    wipe(wall,lambda a,b,c:x-.0003<=a<=X+.0003 and y-.34<b<y+.34 and z-.0003<=c<=Z+.0003)
    box('Cut exterior left return',x-.095,x+.07,y-.291,y+.17,z-.08,Z+.08,trim)
    box('Cut exterior right return',X-.07,X+.095,y-.291,y+.17,z-.08,Z+.08,trim)
    box('Cut exterior sill',x-.1,X+.1,y-.37,y+.17,z-.11,z+.035,trim)
    box('Cut exterior lintel',x-.10,X+.10,y-.34,y+.17,Z-.035,Z+.135,trim)

for row in p['windows']:
    x,X,y,z,Z=row['boundsFt']
    if row['cutNewOpening']:
        cut(row['boundsFt'])
    elif row['level'] is not None:
        wipe(glass,lambda a,b,c:x-.006<=a<=X+.006 and y+.027<=b<=y+.095 and z-.006<=c<=Z+.006)
        # Legacy mullions are on the original wall plane. Skip stone casing.
        wipe(frame,lambda a,b,c:x-.109<=a<=X+.109 and y-.075<=b<=y+.061 and
              ((z+.10<c<Z-.10) or (x+.14<a<X-.14 and z-.081<c<Z+.081)))

def remove(o):
    changed.add(o.name);bpy.data.objects.remove(o,do_unlink=True)

for o in tuple(scene.objects):
    if o.name in ('Inset attic accent pane','Attic accent horizontal rail','Lockwood oak rail',
                   'Lockwood door glass in cut opening','Lockwood recessed panel','Lockwood entry jamb',
                   'Juliet window guard rail','Juliet fastened end returns') or o.name.startswith(
                   ('Lockwood covered doorway','Lockwood limestone porch support')):
        remove(o)

probes={}
def panes(row):
    x,X,y,z,Z=row['boundsFt']
    breaks={sum(row['sashColumns'][:j]) for j in range(1,len(row['sashColumns']))}
    for name,(a,b,c,d,e) in pane_bounds(row):
        if row is p['entry']:
            name=name.replace('Scheduled window pane ','Scheduled door pane ')
        box(name,a,b,c,c+.048,d,e,glazing)
        probes[name]=[(a+b)/2,c,(d+e)/2]
    for i in range(1,row['columns']):
        k=x+(X-x)*i/row['columns'];w=.096 if i in breaks else .045
        box(f'Lockwood {row["id"]} stile {i}',k-w,k+w,y-(.082 if i in breaks else .045),y+.103,z,Z,dark)
    for i,f in enumerate(row['rowBreaks'][1:-1],1):
        h=z+(Z-z)*f
        box(f'Lockwood {row["id"]} rail {i}',x,X,y-.048,y+.098,h-.05,h+.05,dark)

for row in p['windows']+[p['entry']]:panes(row)
x,X,y,z,Z=p['entry']['boundsFt']
# Two glazed leaves in the plan's original rough opening, with real jambs and hardware.
for i,a,b,c,d in [(1,x-.10,x+.06,z-.12,Z+.14),(2,X-.06,X+.1,z-.12,Z+.14),
                  (3,x,X,Z-.05,Z+.15),(4,x,X,z-.16,z+.04)]:
    box(f'Entry dark frame {i}',a,b,y-.12,y+.16,c,d,dark)
box('Entry pair bronze pull',(x+X)/2-.19,(x+X)/2+.19,y-.24,y-.084,z+2.7,z+2.78,dark)
# Pair is centered in the full old door-and-sidelight cutout; the entry is still recessed.
box('Entry restored masonry above doors',42.26,48.25,-1.145,-.74,8.63,10.14,masonry)


joins=[]
def join(a,b,x,y):joins.append([a,b,x,y])
for rake in p['roofRakes']:
    n=rake['name']; A,B,C=map(tuple,rake['outer'])
    low=lambda P:(P[0],P[1],P[2]-rake['dropFt'])
    inner=lambda P:(P[0],rake['wallY'],P[2]-rake['dropFt'])
    for i,(a,b) in enumerate(((A,B),(B,C)),1):
        face=f'{n} rake silhouette {i}';edge=f'{n} returned soffit {i}'
        sheet(face,[a,low(a),low(b),b],trim)
        sheet(edge,[low(a),inner(a),inner(b),low(b)],trim)
        join(face,edge,low(a),low(b))
        join('Left living gable slope',face,a,b)

x,X,y,Y,z=41.75,49.3,-4.39,-.63,10.72
a,b,c,d=(x,y,z),(X,y,z),(X,Y,z+.12),(x,Y,z+.12)
sheet('Lockwood entry canopy skin',[a,b,c,d],lead)
def under(q):return (q[0],q[1],9.90)
for label,a,b in [('front',a,b),('right',b,c),('left',d,a)]:
    fascia='Lockwood deep entry '+label+' fascia'
    sheet(fascia,[a,under(a),under(b),b],masonry)
    join(fascia,'Lockwood entry full soffit',under(a),under(b))
sheet('Lockwood entry full soffit',[(x,Y,9.90),(X,Y,9.90),(X,y,9.90),(x,y,9.90)],trim)
for label,a,b in [('west',41.87,42.45),('east',48.68,49.20)]:
    box(f'Lockwood entry {label} masonry return',a,b,-4.17,-.66,.82,9.90,masonry)
for i in range(6):
    h=10.8+.36*i
    box(f'Lockwood above-entry railing course {i}',42.02,49.05,-4.15,-4.07,h,h+.06,dark)
for x in (42.02,45.55,49.0):
    box('Lockwood above-entry guard post',x,x+.06,-4.17,-4.05,10.72,12.70,dark)

bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_extras=True,export_normals=True,export_texcoords=True)
result={'sha256':sha(out),'baseSha256':sha(source),'planSha256':sha(plan),'paneProbes':probes,'joins':joins,
        'changed':sorted(changed),'windows':p['windows'],'entry':p['entry']}
out.with_suffix('.reference.json').write_text(json.dumps(result,indent=2)+'\n')
