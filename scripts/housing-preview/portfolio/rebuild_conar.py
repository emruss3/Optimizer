"""Replace Conar's porch glazing with a real entry, add rear openings and rebuild its detached three-car garage.

blender -b --python-exit-code 1 --python rebuild_conar.py -- PLACEMENT_DIR
Original geometry, separate from the Sara Ann reference.
"""
import pathlib
import sys
import bmesh
import bpy
from mathutils import Vector

root = pathlib.Path(sys.argv[sys.argv.index('--') + 1])
FT = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'fr01-v1.glb'))

def material(name, rgb, roughness=.7, metal=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    node=m.node_tree.nodes['Principled BSDF']
    node.inputs['Base Color'].default_value=(*rgb,1)
    node.inputs['Roughness'].default_value=roughness
    node.inputs['Metallic'].default_value=metal
    return m

def mesh(name, vertices, faces, m):
    g=bpy.data.meshes.new(name)
    g.from_pydata([[p*FT for p in q] for q in vertices],[],faces)
    g.update()
    o=bpy.data.objects.new(name,g)
    bpy.context.collection.objects.link(o)
    if m: g.materials.append(m)
    return o

def box(name,x,y,z,X,Y,Z,m):
    vs=[(a,b,c) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]]
    return mesh(name,vs,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],m)

def point(ob,v):
    return (ob.matrix_world@v.co)/FT

def clear_faces(ob, match):
    bm=bmesh.new()
    bm.from_mesh(ob.data)
    faces=[f for f in bm.faces if all(match(*point(ob,v)) for v in f.verts)]
    if faces:
        bmesh.ops.delete(bm,geom=faces,context='FACES')
        bm.to_mesh(ob.data)
    bm.free()
    return len(faces)

shell=bpy.data.objects['Deep left hip wing front']
cream=shell.data.materials[0]
oak=material('Conar front quarter-sawn white oak',(.31,.162,.073),.53)
shade=material('Conar door panel reveal',(.16,.079,.036),.60)
frame=material('Conar painted charcoal joinery',(.047,.044,.038),.46)
bronze=material('Conar antique brass handle',(.47,.32,.12),.32,.67)
glass=material('Conar clear shaded glazing',(.115,.18,.21),.18)
stone=material('Conar limestone sill',(.49,.44,.38))
concrete=material('Conar broom-finished concrete',(.33,.31,.28),.85)
existing_glazing=bpy.data.objects['Deep left hip wing front window glazing']
existing_glazing.data.materials[0]=glass

# Tie the full conditioned shell to the same grade as the porch, instead of
# exposing the old 1.68-foot floating wall bases and the garage beyond them.
foundation=material('Conar warm base masonry',(.47,.44,.39))
for x,y,X,Y in [(0,0,17,39),(17,3,25,41),(25,-1.15,46,41)]:
    box('Continuous foundation under house',x,y,0,X,Y,1.68,foundation)


# Keep the tall bay's original header and upper silhouette. Open its floor sill,
# remove glass and mullions from the bay only, then make an operable oak entry
# under a divided transom. Clear the existing masonry instead of masking it.
assert clear_faces(shell,lambda x,y,z:29.64<=x<=33.46 and -1.41<=y<=-.89 and 1.67<=z<=3.96)
for name in ['Deep left hip wing front window glazing','Deep left hip wing front frame mullion','Window aperture depth return','Inset upper reveal and header shadow']:
    o=bpy.data.objects[name]
    assert clear_faces(o,lambda x,y,z:29.44<=x<=33.67 and -1.57<=y<=-.85 and 3.81<=z<=13.73) or name in ['Window aperture depth return','Inset upper reveal and header shadow']
for x in (29.65,33.27):
    box('Portico full-height jamb',x,-1.53,1.77,x+.18,-.98,13.52,frame)
box('Portico masonry threshold',29.65,-1.73,1.72,33.45,-.84,1.84,stone)
for z in (9.29,13.35):
    box('Portico transom horizontal',29.83,-1.51,z,33.27,-.97,z+.15,frame)
box('Portico transom glass',29.83,-1.225,9.44,33.27,-1.14,13.35,glass)
box('Portico transom vertical',31.48,-1.50,9.44,31.61,-1.11,13.35,frame)
box('Recessed oak entry leaf',29.85,-1.43,1.84,33.25,-1.20,9.29,oak)
box('Oak front door glazed opening shadow',30.42,-1.45,6.26,32.68,-1.43,8.79,shade)
box('Oak front door clear light',30.52,-1.48,6.36,32.58,-1.44,8.69,glass)
for z in (2.34,4.12):
    box('Oak front door recessed panel',30.39,-1.462,z,32.71,-1.429,z+1.46,shade)
    box('Oak front door panel bead',30.47,-1.481,z+.08,32.63,-1.457,z+1.38,oak)
box('Front door bronze lock plate',32.83,-1.55,4.58,32.98,-1.428,5.34,bronze)
box('Front door bronze pull',32.88,-1.67,4.67,32.95,-1.54,5.25,bronze)

def clear_wall(label, a,b,y,z,Z):
    cutter=box('Temporary masonry cutter',a,y-.52,z,b,y+.52,Z,None)
    m=shell.modifiers.new(label+' true opening','BOOLEAN')
    m.operation='DIFFERENCE'
    m.solver='EXACT'
    m.object=cutter
    bpy.context.view_layer.objects.active=shell
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(cutter,do_unlink=True)

def rear_opening(label,a,b,y,z,Z,leaf=False):
    clear_wall(label,a,b,y,z,Z)
    for x in (a,b-.17):
        box(label+' jamb',x,y-.20,z,x+.17,y+.33,Z,frame)
    for h in (z,Z-.17):
        box(label+' horizontal frame',a+.17,y-.20,h,b-.17,y+.30,h+.17,frame)
    if not leaf:
        box(label+' glass',a+.17,y+.008,z+.17,b-.17,y+.055,Z-.17,glass)
        c=(a+b)/2
        box(label+' mullion',c-.06,y-.02,z+.17,c+.06,y+.19,Z-.17,frame)
        box(label+' limestone sill',a-.13,y-.13,z-.12,b+.13,y+.44,z+.012,stone)
    else:
        box(label+' leaf',a+.17,y-.035,z+.17,b-.17,y+.10,Z-.17,oak)
        box(label+' light',a+.48,y+.102,z+4.23,b-.48,y+.122,Z-.58,glass)
        box(label+' handle',a+.30,y+.10,z+3.21,a+.44,y+.29,z+3.87,bronze)
        box(label+' landing',a-.47,y+.20,0,b+.47,y+1.3,1.70,concrete)
        box(label+' middle step',a-.47,y+1.3,0,b+.47,y+2.15,1.12,concrete)
        box(label+' bottom step',a-.47,y+2.15,0,b+.47,y+3,.56,concrete)

rear_opening('Primary bedroom rear glazing',4.5,12.5,39,4.35,10)
rear_opening('Mudroom rear entry',20,23.55,41,1.71,9.37,True)
rear_opening('Kitchen rear glazing',32,41,41,5.35,10.1)
rear_opening('Flex loft rear glazing',5,12,39,15.45,20.2)
rear_opening('Upper bedroom rear glazing',32,40,41,15.4,20.35)

def clear_masonry_at(ob, p, direction, minimum):
    inv=ob.matrix_world.inverted()
    ray_o=inv@(Vector(p)*FT)
    ray_d=(inv.to_3x3()@Vector(direction)).normalized()
    hit,q,*_ = ob.ray_cast(ray_o,ray_d)
    assert not hit or ((ob.matrix_world@q)/FT-Vector(p)).length>minimum, (p,hit,q)

clear_masonry_at(shell,(31.55,-1.76,2.75),(0,1,0),.92)
for a,b,y,z,Z in [(4.5,12.5,39,4.35,10),(20,23.55,41,1.71,9.37),(32,41,41,5.35,10.1),(5,12,39,15.45,20.2),(32,40,41,15.4,20.35)]:
    clear_masonry_at(shell,((a+b)/2,y+.45,(z+Z)/2),(0,-1,0),.95)

old={'Garage masonry','Recessed garage sectional','Garage frame and fascia','Accessory roof shingles'}
for ob in list(bpy.context.scene.objects):
    if ob.type=='MESH' and any(m.name in old for m in ob.data.materials if m):
        bpy.data.objects.remove(ob,do_unlink=True)

wall=material('Conar garage warm masonry',(.63,.58,.49))
trim=material('Conar garage limestone trim',(.74,.69,.60))
roof=material('Conar accessory charcoal shingle',(.067,.063,.058),.83)
panel=material('Conar garage warm charcoal sectional',(.16,.132,.106),.57)
inset=material('Conar raised sectional profile',(.198,.164,.132),.60)
x,X,y,Y=12,46,45,69
box('Garage concrete slab',x,y,-.10,X,Y,.13,concrete)
for a,b in ((x,x+.43),(X-.43,X)):
    box('Garage side masonry',a,y,.13,b,Y,9.8,wall)
# A service leaf faces the house, entirely separate from vehicle access.
for a,b in ((x,18.4),(21.7,X)):
    box('Garage front return',a,y,.13,b,y+.43,9.8,wall)
box('Garage entry lintel masonry',18.4,y,7.32,21.7,y+.43,9.8,wall)
box('Garage house-side hinged entry',18.57,y+.13,.13,21.53,y+.26,7.31,panel)
box('Garage house-side threshold',18.37,y-.42,.02,21.73,y+.15,.145,concrete)
for a,b in ((x,15),(31,33.5),(42.5,X)):
    box('Garage alley wall return',a,Y-.43,.13,b,Y,9.8,wall)
for lo,hi in ((15,31),(33.5,42.5)):
    box('Garage structural lintel',lo,Y-.43,7.82,hi,Y,9.8,wall)
    box('Garage rear door lintel',lo-.16,Y-.16,7.75,hi+.16,Y+.12,7.99,trim)
    for i in (lo,hi-.16):
        box('Garage rear jamb',i,Y-.20,.13,i+.16,Y+.10,7.79,trim)
    for j in range(4):
        h=.13+j*1.92
        box('Garage operating section',lo+.16,Y-.21,h,hi-.16,Y+.01,h+1.883,panel)
        n=4 if hi-lo>12 else 2
        for i in range(n):
            a=lo+.16+i*(hi-lo-.32)/n
            b=a+(hi-lo-.32)/n
            box('Garage raised section tooling',a+.20,Y+.011,h+.25,b-.20,Y+.035,h+1.62,inset)
centre=(x+X)/2
mesh('Garage masonry gables',[(x,y,9.78),(X,y,9.78),(centre,y,14.15),(x,Y,9.78),(X,Y,9.78),(centre,Y,14.15)],[(2,1,0),(3,4,5)],wall)
for a,b,h,H in ((x-.67,centre,9.62,14.24),(centre,X+.67,14.24,9.62)):
    mesh('Garage two-slope shingle roof',[(a,y-.62,h),(b,y-.62,H),(b,Y+.62,H),(a,Y+.62,h)],[(0,1,2,3)],roof)
    for q in (y-.64,Y+.58):
        mesh('Garage raked trim',[(a,q,h-.20),(b,q,H-.20),(b,q,H),(a,q,h)],[(0,1,2,3)],trim)
for a,b in ((x-.7,x-.56),(X+.56,X+.7)):
    box('Garage gutter and eave',a,y-.64,9.47,b,Y+.63,9.66,trim)
box('Garage ridge cap',centre-.19,y-.62,14.17,centre+.19,Y+.62,14.29,roof)

bpy.context.view_layer.update()
p=[ob.matrix_world@v.co for ob in bpy.context.scene.objects if ob.type=='MESH' for v in ob.data.vertices]
print('Exterior bounds in model feet',[[round(f(q[i] for q in p)/FT,4) for i in range(3)] for f in (min,max)])
bpy.ops.export_scene.gltf(filepath=str(root/'fr01-v2.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
