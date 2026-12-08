"""Bring Conar's custom elevation closer to its Franklin precedent.

blender -b --python-exit-code 1 --python refine_conar_reference.py -- PLACEMENT_DIR
Updates the authored envelope only. This is not a builder's measured elevation.
All geometric dimensions below are original model feet.
"""
from pathlib import Path
import math
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Vector

root=Path(sys.argv[sys.argv.index('--')+1])
ft=.3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'fr01-v4.glb'))
shell=bpy.data.objects['Deep left hip wing front']

def material(name,rgb,rough=.64,metal=0):
    m=bpy.data.materials.new(name);m.use_nodes=True
    n=m.node_tree.nodes.get('Principled BSDF')
    n.inputs['Base Color'].default_value=(*rgb,1)
    n.inputs['Roughness'].default_value=rough
    n.inputs['Metallic'].default_value=metal
    return m

trim=material('Conar warm white exterior millwork',(.82,.814,.776),.61)
alum=material('Conar graphite window joinery',(.026,.031,.034),.42,.27)
g1=material('Conar dark sky-facing clear glazing',(.066,.128,.165),.23,.18)
g2=material('Conar shaded lower glazing',(.039,.060,.065),.27,.12)
metal=material('Conar standing-seam porch gray steel',(.083,.095,.101),.43,.46)
shake=material('Conar pale upper gable shake field',(.683,.688,.661),.84)
shake_edge=material('Conar pale upper gable shake edge',(.735,.737,.700),.76)

def mesh(name,vs,faces,m):
    d=bpy.data.meshes.new(name);d.from_pydata([[a*ft for a in p] for p in vs],[],faces);d.update()
    o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o)
    if m: d.materials.append(m)
    if m: o['reference_layer']=True
    return o

def box(name,x,y,z,X,Y,Z,m):
    return mesh(name,[(a,b,c) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]],
      [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],m)

def profile(name,points,y,Y,m):
    n=len(points)
    return mesh(name,[(x,a,z) for a in (y,Y) for x,z in points],
      [tuple(range(n)),tuple(range(2*n-1,n-1,-1))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],m)

def strip(name,a,b,width,depth,mat):
    p,q=Vector(a),Vector(b)
    d=(q-p).normalized(); n=Vector((-d.z,0,d.x)).normalized()*(width*.5)
    v=[p+n,p-n,q-n,q+n]; vs=[tuple(t+Vector((0,k,0))) for k in (0,depth) for t in v]
    return mesh(name,vs,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

def roof(name,vs,mat):
    return mesh(name,vs+[(x,y,z-.12) for x,y,z in vs],
      [(0,1,2,3),(7,6,5,4),(4,5,1,0),(5,6,2,1),(6,7,3,2),(7,4,0,3)],mat)

def wipe(obj, match):
    m=bmesh.new();m.from_mesh(obj.data)
    faces=[f for f in m.faces if all(match(*((obj.matrix_world@v.co)/ft)) for v in f.verts)]
    if faces:
        bmesh.ops.delete(m, geom=faces, context='FACES')
        m.to_mesh(obj.data);obj.data.update()
    m.free()

def cut(x,X,y,Y,z,Z):
    cutter=box('temporary-cutter',x,y,z,X,Y,Z,None)
    mod=shell.modifiers.new('True model aperture','BOOLEAN');mod.operation='DIFFERENCE';mod.solver='EXACT';mod.object=cutter
    bpy.context.view_layer.objects.active=shell
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter,do_unlink=True)

def ray_front(x,z):
    inv=shell.matrix_world.inverted()
    hit,p,*_=shell.ray_cast(inv@(Vector((x,-5,z))*ft),
                           (inv.to_3x3()@Vector((0,1,0))).normalized())
    return (shell.matrix_world@p).y/ft if hit else 999

def doubled_sash(name,x,X,y,z,Z,pair=True):
    mull=(x+X)/2
    box(name+' recessed black frame',x-.04,y-.14,z-.035,x+.17,y+.11,Z+.05,alum)
    box(name+' recessed black frame',X-.17,y-.14,z-.035,X+.04,y+.11,Z+.05,alum)
    for h in [z,Z-.15]:
        box(name+' frame header and sill',x+.16,y-.14,h,X-.16,y+.12,h+.15,alum)
    if pair:
        box(name+' full-depth center division',mull-.17,y-.15,z+.13,mull+.17,y+.10,Z-.135,alum)
    for a,b in [(x+.17,mull-.17),(mull+.17,X-.17)] if pair else [(x+.17,X-.17)]:
        s=(a+b)/2
        mid=z+(Z-z)*.55
        for low,high,gl in [(z+.15,mid-.045,g2),(mid+.045,Z-.145,g1)]:
            box(name+' clear glazed sash',a,y+.045,low,b,y+.073,high,gl)
        box(name+' meeting rail',a,y-.115,mid-.045,b,y+.08,mid+.045,alum)
        box(name+' true upper muntin',s-.027,y-.10,mid+.04,s+.027,y+.08,Z-.14,alum)
        z2=mid+(Z-mid)*.51
        box(name+' true upper muntin',a,y-.10,z2-.026,b,y+.08,z2+.026,alum)
    for a in (x-.135,X-.025):
        box(name+' white outer casing',a,y-.18,z-.05,a+.16,y-.05,Z+.16,trim)
    box(name+' white lintel',x-.15,y-.19,Z+.005,X+.15,y-.03,Z+.164,trim)
    box(name+' projecting stone sill',x-.18,y-.24,z-.10,X+.18,y+.03,z+.022,trim)

windows=[
 ('Double-height left street sash',6.16,12.14,0,2.86,12.02,True),
 ('Paired upper-left street sash',6.86,13.34,0,15.00,20.04,True),
 ('Paired upper-right street sash',33.36,38.94,-2.02,15.04,20.26,True),
 ('Porch living-room sash',35.46,41.84,-1.15,3.88,12.23,True),
]
for name,x,X,y,z,Z,doubled in windows:
    for o in (v for v in list(bpy.context.scene.objects) if v.type=='MESH' and v.name.startswith(('Deep left hip wing front window glazing','Deep left hip wing front frame mullion','Window aperture depth return','Inset upper reveal and header shadow'))):
        wipe(o,lambda q,k,r:x-.39<=q<=X+.39 and y-.66<=k<=y+.76 and z-.39<=r<=Z+.56)
    # The largest change is the lower left sill, but trim and real casements
    # use the same actual opening on all four street-facing bays.
    cut(x-.008,X+.008,y-.45,y+.83,z,Z)
    doubled_sash(name,x,X,y,z,Z,doubled)

# The precedent identifies these as glazed windows, not a louvre substitute.
# Measure the original shell before cutting rather than guessing the recess.
centre=(26.90,29.20,16.8,22.0)
lo,hi,z,Z=centre
y=ray_front((lo+hi)/2,(z+Z)/2)
assert y<1, ('missing recessed stair wall',y)
cut(lo,hi,y-.23,y+.79,z,Z)
doubled_sash('Recessed centre stair casement',lo,hi,y,z,Z,False)
attic=(34.67,36.23,25.63,28.04)
lo,hi,z,Z=attic
y=ray_front((lo+hi)/2,(z+Z)/2)
assert y<1, ('missing forward gable wall',y)
o=bpy.data.objects.get('Upper gable vent louvre')
if o: bpy.data.objects.remove(o,do_unlink=True)
cut(lo,hi,y-.27,y+.72,z,Z)
doubled_sash('Forward gable attic casement',lo,hi,y,z,Z,False)

# The broad curved left bay cap is one continuous framed wood-and-metal
# assembly, including the top, vertical endcaps and the lower white cornice.
steps=22
span=(5.9,14.30); mid=sum(span)*.5
line=[]
for i in range(steps+1):
    x=span[0]+i*(span[1]-span[0])/steps
    arc=max(0,1-((x-mid)/(span[1]-mid))**2)
    line.append((x,21.31+.89*arc))
profile('True curved upper bay crown',[(x,20.87) for x,_ in line]+[(x,z) for x,z in reversed(line)],-.82,-.30,trim)
for (x,z),(X,Z) in zip(line,line[1:]):
    roof('Curved cap dark standing-seam roof',[(x,-.92,z),(X,-.92,Z),(X,.20,Z+.30),(x,.20,z+.30)],metal)
box('Curved cap white lower drip',5.78,-.91,20.81,14.40,-.20,20.95,trim)
for i in range(8):
    x=5.12+1.15*i
    strip('Physical ribs on the left lower hood',(x,-1.91,13.11),(x,.09,13.42),.056,.04,metal)

# Two distinct white front gables behind the veranda. Their cheek projection
# is unchanged; add the real boxed rake and underside bracket rhythm.
for label,left,peak,right in [
 ('Rear tall gable',(16.56,1.954,23.42),(31.50,1.958,35.48),(46.45,1.819,23.50)),
 ('Forward gable',(24.52,-2.40,21.35),(34.85,-2.92,30.56),(45.24,-2.92,21.32)),
]:
    for a,b in [(left,peak),(peak,right)]:
        strip(label+' outer painted rake',a,b,.38,.32,trim)
        u=Vector(a)*.973+Vector(b)*.027;v=Vector(a)*.027+Vector(b)*.973
        u.z-=.36;v.z-=.36;u.y+=.055;v.y+=.055
        strip(label+' inset shadow band',tuple(u),tuple(v),.13,.28,trim)
    # Use genuine individual shake courses only around the forward small
    # attic casement. Their regularly stepped front edges read at lot scale.
    if label=='Forward gable':
        for j in range(11):
            z=23.0+j*.615
            half=10.2*(30.50-z)/(30.50-21.35)-.35
            a,b=34.85-half,34.85+half
            if half<.26: break
            for lo,hi in ([(a,min(34.54,b)),(max(36.37,a),b)] if 25.53<z<28.20 else [(a,b)]):
                if hi<=lo: continue
                x=lo
                while x<hi:
                    X=min(hi,x+(.77 if (int(x*7)+j)%4 else 1.03))
                    y=-2.29 if x>26.31 else -2.13
                    # Keep the cut attic trim visibly clear of foreground shake.
                    if not (x<36.4 and X>34.51 and z<28.20 and z+.56>25.53):
                        box('Individual pale gable shake',x+.015,y,z,X-.015,y+.032,z+.54,shake_edge if j%4==0 else shake)
                    x=X

# Larger, site-visible veranda gable and keyed roof tie-in. The original
# foundation, landing, stairs, gutters and column centers remain where they were.
ridge=(29.61,-10.78,15.66); a=(24.58,-10.75,12.43); b=(34.81,-10.75,12.43)
roof('Left verandah pediment roof',[a,ridge,(29.61,-1.60,15.66),(24.58,-1.60,12.72)],metal)
roof('Right verandah pediment roof',[ridge,b,(34.81,-1.60,12.72),(29.61,-1.60,15.66)],metal)
profile('Verandah white triangular pediment',[(a[0],a[2]),(b[0],b[2]),(ridge[0],ridge[2])],-10.69,-10.46,trim)
for c,d in [(a,ridge),(ridge,b)]:
    strip('Verandah deep painted rakes',c,d,.37,.27,trim)
points=[]
for i in range(33):
    x=26.65+i*(32.57-26.65)/32
    z=10.83+1.58*math.sqrt(max(0,1-((x-29.61)/2.96)**2))
    points.append((x,z))
profile('Verandah true curved archivolt',points+[(x,z+.22) for x,z in reversed(points)],-10.30,-10.06,trim)

for x,y in [(25.2,-9.03),(33.98,-9.03),(40.12,-9.03),(46.15,-9.03),(51.92,-9.03),(51.92,6.12)]:
    box('Square porch column deep cap',x-.50,y-.44,11.75,x+.50,y+.44,12.07,trim)
    box('Square porch column necking',x-.39,y-.34,11.40,x+.39,y+.34,11.79,trim)
    box('Square porch column plinth wrap',x-.43,y-.39,1.70,x+.43,y+.39,2.21,trim)
# Outer return rail provides a visible finite side porch, rather than a
# float-cut white return roof. It leaves the side opening at the column bay.
for z in (2.06,4.56):
    box('Porch return paint-grade rail',51.80,-7.6,z,52.00,-3.72,z+.13,trim)
for i in range(10):
    y=-7.42+i*.368
    box('Porch return individual baluster',51.85,y,2.10,51.955,y+.105,4.59,trim)

def tone(name, amount, add):
    m=bpy.data.materials.get(name)
    if not m or not m.use_nodes:return
    for n in m.node_tree.nodes:
        if n.type!='TEX_IMAGE' or not n.image or n.image.colorspace_settings.name=='Non-Color':
            continue
        image=n.image
        values=np.empty(len(image.pixels),dtype=np.float32)
        image.pixels.foreach_get(values)
        rgba=values.reshape(-1,4)
        rgba[:,:3]=np.clip(rgba[:,:3]*amount+np.array(add,dtype=np.float32),0,1)
        image.pixels.foreach_set(values)
        image.update();image.pack()
tone('Conar hand-painted lap siding PBR',.72,(.30,.31,.31))
tone('Conar pressed clay foundation PBR',.90,(.099,.084,.066))

groups={}
for o in list(bpy.context.scene.objects):
    if o.type=='MESH' and o.get('reference_layer'):
        basis=(o.data.materials[0].name, 'casement' if 'casement' in o.name else 'sash' if 'sash' in o.name else 'trim')
        groups.setdefault(basis,[]).append(o)
for (mat,group),objects in groups.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:o.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    if len(objects)>1:bpy.ops.object.join()
    objects[0].name='Conar V5 '+group+' '+mat

bpy.context.view_layer.update()
assert ray_front(28.0,19.2)>-1.2
assert ray_front(35.42,26.55)>-1.2
ps=[o.matrix_world@v.co/ft for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
bounds=[[round(fn(p[i] for p in ps),3) for i in range(3)] for fn in (min,max)]
print('Conar V5 bounds ft',bounds)
lo,hi=((-0.9,-11.9,-.12),(52.8,69.7,35.7))
assert all(a>=l-.004 and b<=h+.004 for a,b,l,h in zip(*bounds,lo,hi)), bounds
bpy.ops.export_scene.gltf(filepath=str(root/'fr01-v5.glb'),export_format='GLB',
                          export_texcoords=True,export_normals=True)
