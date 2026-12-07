"""Rebuild Warwick as an original street-accessed Tudor, retaining the frontage.

blender -b --python-exit-code 1 --python rebuild_warwick.py -- PLACEMENT_DIR
"""
from pathlib import Path
import sys
import bpy
from mathutils import Vector

FT = .3048
root = Path(sys.argv[sys.argv.index('--')+1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'gh01-v1.glb'))
masonry = bpy.data.objects['Main forward Tudor gable lower masonry']
brick = bpy.data.materials['creambrick']
asphalt = bpy.data.materials['roof']
stone = bpy.data.materials['limestone']
bronze = bpy.data.materials['darkbronze']

# Old inward door and added alley door live in separate glTF primitives.
for label in ('Overhead door raised perimeter','Framed overhead door panel','Stone garage head','Garage room floor'):
    bpy.data.objects.remove(bpy.data.objects[label],do_unlink=True)

def dim(y):
    if y <= 7.6:
        return y
    if y <= 16.4:
        return 7.6 +(y-7.6)*23.9/8.8
    if y <= 24.7:
        return 31.5+(y-16.4)*11.2/8.3
    return 42.7+(y-24.7)*3.3/1.3

for ob in list(bpy.context.scene.objects):
    if ob.type != 'MESH':
        continue
    mx=ob.matrix_world
    inv=mx.inverted()
    for v in ob.data.vertices:
        p=mx@v.co
        p.y=dim(p.y/FT)*FT
        v.co=inv@p
    ob.data.update()

def material(name,color,rough=.72,metal=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    n=m.node_tree.nodes['Principled BSDF']
    n.inputs['Base Color'].default_value=(*color,1)
    n.inputs['Roughness'].default_value=rough
    n.inputs['Metallic'].default_value=metal
    return m

panel=material('Court door painted bronze',(.091,.077,.061),.47)
glass=material('Rear shadow blue glass',(.10,.15,.175),.24)
concrete=material('Garage and landing honed concrete',(.37,.344,.312))
head=material('Buff limestone lintel',(.59,.53,.44),.76)

def mesh(name,vs,faces,mat=None):
    g=bpy.data.meshes.new(name)
    g.from_pydata([[c*FT for c in q] for q in vs],[],faces)
    g.update()
    o=bpy.data.objects.new(name,g)
    bpy.context.collection.objects.link(o)
    if mat:
        g.materials.append(mat)
        uvs=g.uv_layers.new(name='UVMap')
        for f in g.polygons:
            drop=max(range(3),key=lambda i:abs(f.normal[i]))
            axes=tuple(i for i in range(3) if i!=drop)
            for k in f.loop_indices:
                p=vs[g.loops[k].vertex_index]
                uvs.data[k].uv=(p[axes[0]]*.20,p[axes[1]]*.20)
    return o

def box(name,a,b,c,A,B,C,mat=None):
    vs=[(x,y,z) for z in (c,C) for x,y in [(a,b),(A,b),(A,B),(a,B)]]
    return mesh(name,vs,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

# Make the former vehicle bays conditioned wall space, not blocked doors.
box('Infilled former inward vehicle reveal',36.88,-7.92,.58,37.52,7.52,8.57,brick)
box('Infilled former alley vehicle reveal',42.01,30.52,.58,58.39,32.31,8.49,brick)

def cut(name,bounds,wall=masonry):
    blade=box('Temporary '+name,*bounds)
    mod=wall.modifiers.new(name,'BOOLEAN')
    mod.operation='DIFFERENCE'; mod.solver='EXACT'; mod.object=blade
    bpy.context.view_layer.objects.active=wall
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(blade,do_unlink=True)

def ray(obj, at, toward):
    inv=obj.matrix_world.inverted()
    hit,pt,*_=obj.ray_cast(inv@(Vector(at)*FT),(inv.to_3x3()@Vector(toward)).normalized())
    return tuple(v/FT for v in obj.matrix_world@pt) if hit else None

def back_opening(name,lo,hi,datum,bottom,top,door=False):
    cut(name,(lo,datum-1.12,bottom,hi,datum+1.20,top))
    q=ray(masonry,((lo+hi)/2,datum+1,(bottom+top)/2),(0,-1,0))
    assert q is None or q[1]<datum-1.15,(name,q)
    for x in (lo,hi-.15):
        box(name+' bronze jamb',x,datum-.18,bottom,x+.15,datum+.30,top,bronze)
    for z in (bottom,top-.15):
        box(name+' horizontal rail',lo+.15,datum-.18,z,hi-.15,datum+.30,z+.15,bronze)
    box(name+' glass',lo+.15,datum-.15,bottom+.15,hi-.15,datum-.08,top-.15,glass)
    for i in range(1,3):
        x=lo+(hi-lo)*i/3
        box(name+' divided lite',x-.045,datum-.10,bottom+.15,x+.045,datum+.13,top-.15,bronze)
    box(name+' limestone lintel',lo-.20,datum+.38,top,hi+.20,datum+.9,top+.22,head)
    if not door:
        box(name+' limestone sill',lo-.19,datum+.30,bottom-.18,hi+.19,datum+.94,bottom+.04,head)

back_opening('Primary bedroom garden window',4.1,13.8,46,3,9.25)
back_opening('Rear terrace French doors',20.2,26.5,46,.63,9.1,True)
back_opening('Upstairs garden bedroom window',3.7,11.5,46,13.5,18.3)
back_opening('Second upstairs garden bedroom window',19,25.8,46,13.5,18.3)
def side_window(name,x,a,b,z,Z,right):
    cut(name,(x-.6,a,z,x+.6,b,Z))
    sign=1 if right else -1
    q=ray(masonry,(x+sign*.58,(a+b)/2,(z+Z)/2),(-sign,0,0))
    assert q is None or sign*q[0] < sign*x-.62,(name,q)
    side_glass(name,x,a,b,z,Z,sign)

def side_glass(name,x,a,b,z,Z,sign):
    def frame(label,u,v,y1,z1,z2,y2):
        l,r=sorted((x+sign*u,x+sign*v))
        box(name+' '+label,l,y1,z1,r,y2,z2,bronze)
    for j in (a,b-.15):
        frame('vertical jamb',-.15,.23,j,z,Z,j+.15)
    for j in (z,Z-.15):
        frame('header and rail',-.15,.23,a+.15,j,j+.15,b-.15)
    for j in (a+(b-a)/3,a+2*(b-a)/3):
        frame('divided lite',-.08,.16,j-.035,z+.15,Z-.15,j+.035)
    l,r=sorted((x-sign*.15,x-sign*.08))
    box(name+' glass',l,a+.15,z+.15,r,b-.15,Z-.15,glass)
    l,r=sorted((x+sign*.29,x+sign*.81))
    box(name+' limestone sill',l,a-.18,z-.15,r,b+.18,z+.05,head)

side_window('Primary bedroom side garden window',0,34.5,41.4,3.05,9.2,False)
side_window('Sitting room side garden window',63.2,-4.8,2.6,2.5,9.75,True)
box('Rear French door landing',19.75,46,0,27,48.45,.60,concrete)
box('Rear French door garden step',19.75,48.45,0,27,49.45,.30,concrete)

# Link the garage to the conditioned right wing through its mudroom.
cut('Mudroom fire-door reveal',(62.30,24.3,.60,64.1,27.85,8.10))
q=ray(masonry,(64,26.1,4.2),(-1,0,0))
assert q is None or q[0]<62.3,q
box('Mudroom pedestrian door',63.07,24.46,.62,63.22,27.70,7.98,panel)

# The narrow stone garage sits 25.6 feet behind the front gable beside the
# courtyard. The wall opening, slab and lot-planner threshold use the same datum.
x,y,X,Y=63.2,16.,87.2,41.5
width=18
center=75.2
a,b=center-width/2,center+width/2
threshold=.18
lintel=8.25
eave=11.25
peak=16.7
mid=(y+Y)/2
box('Attached vehicle slab',x,y,-.20,X,Y,threshold,concrete)
box('Garage west rear wall',x,31.28,threshold,x+.44,Y,eave,brick)
lights=[(23,27),(31,35)]
for first,last in ((y,23),(27,31),(35,Y)):
    box('Garage east outer wall pier',X-.44,first,threshold,X,last,eave,brick)
for first,last in lights:
    box('Garage east wall below clerestory',X-.44,first,threshold,X,last,5.2,brick)
    box('Garage east wall above clerestory',X-.44,first,8.35,X,last,eave,brick)
    side_glass('Garage clerestory',X,first,last,5.2,8.35,1)
box('Garage back wall',x,Y-.45,threshold,X,Y,eave,brick)
for left,right in ((x,a),(b,X)):
    box('Court masonry pier',left,y,threshold,right,y+.62,eave,brick)
box('Overhead masonry header',a,y,lintel,b,y+.62,eave,brick)
for jamb in (a-.12,b):
    box('Buff stone jamb',jamb,y-.23,threshold,jamb+.12,y+.28,lintel,head)
box('Buff continuous stone head',a-.24,y-.23,lintel,b+.24,y+.28,lintel+.3,head)
for i in range(4):
    z=threshold+i*(lintel-threshold)/4
    high=threshold+(i+1)*(lintel-threshold)/4-.035
    box('Recessed sectional panel',a,y+.19,z,b,y+.32,high,panel)
    box('Inset panel rail',a+.28,y+.132,z+.23,b-.28,y+.20,z+.31,bronze)
for lite in range(8):
    lo=a+.9+lite*(width-1.8)/8
    hi=lo+1.64
    box('Top panel divided glazing',lo,y+.120,7.02,hi,y+.185,7.76,glass)
box('Garage paved threshold',a-.3,y-.022,-.04,b+.3,y+.48,threshold,concrete)

# Scalar roof pieces have thickness, shadow fascia and a metal gutter.
mesh('Outer garage brick gable',[(X,y,eave),(X,Y,eave),(X,mid,peak)],[(0,1,2)],brick)
mesh('Joining garage brick gable',[(x,y,eave),(x,Y,eave),(x,mid,peak)],[(2,1,0)],brick)
for f,T,za,Z in ((y-.66,mid,eave-.17,peak),(mid,Y+.66,peak,eave-.17)):
    mesh('Garage cross-gable roof',[(x-.28,f,za),(X+.65,f,za),(X+.65,T,Z),(x-.28,T,Z),
                                   (x-.28,f,za-.16),(X+.65,f,za-.16),(X+.65,T,Z-.16),(x-.28,T,Z-.16)],
         [(0,1,2,3),(7,6,5,4),(4,5,1,0),(5,6,2,1),(6,7,3,2),(7,4,0,3)],asphalt)
for f in (y-.74,Y+.54):
    box('Dark fascia and gutter',x-.26,f,eave-.35,X+.64,f+.13,eave-.10,bronze)

# Guards directly test that the two original overhead openings became walls.
for at,toward in (((36,0,4),(1,0,0)),((50.2,33,4),(0,-1,0))):
    assert any(ray(ob,at,toward) for ob in bpy.context.scene.objects if ob.name.startswith('Infilled former'))
bounds=[ob.matrix_world@v.co for ob in bpy.context.scene.objects if ob.type=='MESH' for v in ob.data.vertices]
print('Warwick V2 bounds in feet',[[round(f(q[i] for q in bounds)/FT,4) for i in range(3)] for f in (min,max)])
bpy.ops.export_scene.gltf(filepath=str(root/'gh01-v2.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
