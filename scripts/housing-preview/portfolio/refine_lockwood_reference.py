"""Reconcile Lockwood's original study with the visible street reference.

blender -b --python-exit-code 1 --python refine_lockwood_reference.py -- PLACEMENT_DIR
This preserves the plan, fit outline, entrance, and rear garage. The upper
front rail is a shallow window guard, not an added accessible terrace.
"""
from pathlib import Path
import math, random, sys
import bpy

root = Path(sys.argv[sys.argv.index('--')+1])
ft = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'br01-v4.glb'))

def material(name,color,roughness=.58,metallic=0):
    m=bpy.data.materials.new(name);m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*color,1)
    bs.inputs['Roughness'].default_value=roughness
    bs.inputs['Metallic'].default_value=metallic
    return m

paint = material('Lockwood warm-white painted masonry • fine coursing',(.78,.75,.68),.73)
plaster = material('Lockwood warm ivory architectural sills',(.69,.655,.56),.68)
metal = material('Lockwood graphite metalwork • fine guard and front frames',(.039,.042,.041),.44,.27)
panel = material('Lockwood pearl horizontal panel beneath upper front bay',(.75,.731,.68),.58)
panel_joint = material('Lockwood shadowlines in pearl panel',(.285,.278,.256),.77)
glass = material('Lockwood charcoal attic accent glazing',(.025,.047,.055),.28,.18)

# Fine joints and small tone changes in white painted brick, not the old coarse tan ashlar.
sz=256
rng=random.Random(235)
pixels=[]
matrix=[[rng.uniform(.98,1.018) for i in range(7)] for j in range(15)]
for iy in range(sz):
    v=iy*15/sz; row=int(v)
    for ix in range(sz):
        u=ix*7/sz+.5*(row%2)
        d=min(u%1,1-u%1,v%1,1-v%1)
        p=min(1,max(0,(d-.024)*115))
        n=matrix[row][int(u)%7]+rng.uniform(-.014,.014)
        pixels.extend((.91*n*p+.826*(1-p),.887*n*p+.809*(1-p),.824*n*p+.758*(1-p),1))
im=bpy.data.images.new('Lockwood fine mapped painted brick',sz,sz,alpha=False)
im.pixels.foreach_set(pixels);im.pack()
t=paint.node_tree.nodes.new('ShaderNodeTexImage');t.image=im
paint.node_tree.links.new(t.outputs['Color'],paint.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
for ob in bpy.context.scene.objects:
    if ob.type!='MESH' or len(ob.data.materials)!=1:continue
    name=ob.data.materials[0].name
    lname=ob.name.lower()
    if name.startswith('Regional ashlar'):
        ob.data.materials[0]=paint
    elif name in ('Carved limestone return','Lockwood pale limestone sills'):
        ob.data.materials[0]=plaster
    elif name in ('black','Lockwood dark rear joinery') or (name=='white' and 'front side jamb' in lname):
        ob.data.materials[0]=metal

# Batch the new parts by material. Keeping actual profile depth in the GLB
# makes the changes visible both in the catalog and on a lot.
parts={}
def box(label,p,q,m):
    v,f=parts.setdefault((label,m),([],[])); off=len(v)
    x,y,z=p; X,Y,Z=q
    v.extend((a*ft,b*ft,c*ft) for a,b,c in ((x,y,z),(X,y,z),(X,Y,z),(x,Y,z),(x,y,Z),(X,y,Z),(X,Y,Z),(x,Y,Z)))
    f.extend(tuple(off+i for i in face) for face in ((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)))

# The pearl siding band below the central upper window is visible on the photo.
# It uses the existing stone bay's depth and doesn't add to the screened footprint.
box('Upper bay pale siding fascia',(27.17,-2.658,10.86),(40.70,-2.556,15.24),panel)
for i in range(1,8):
    z=10.86+i*.56
    box('Recessed fascia panel shadowlines',(27.20,-2.672,z-.011),(40.67,-2.652,z+.011),panel_joint)

# Shallow black iron guard along the lower edge of the front upper window.
# The foundation and floor plan/thresholds are unchanged.
box('Juliet window guard rail',(27.6,-2.925,15.28),(40.36,-2.825,15.39),metal)
box('Juliet window guard rail',(27.6,-2.935,17.95),(40.36,-2.81,18.09),metal)
for i in range(24):
    x=27.67+i*(12.61/23)
    box('Juliet window guard rail',(x-.027,-2.908,15.36),(x+.027,-2.864,17.98),metal)
for x in (27.56,40.4):
    box('Juliet fastened end returns',(x-.08,-2.91,15.31),(x+.08,-2.58,15.46),metal)
    box('Juliet fastened end returns',(x-.08,-2.91,17.93),(x+.08,-2.58,18.06),metal)

# The reference reads as one tall dark slit set in a pale gable.
box('Inset attic silhouette frame',(37.31,-1.29,28.32),(39.07,-1.115,31.78),metal)
box('Inset attic accent pane',(37.48,-1.304,28.48),(38.90,-1.273,31.61),glass)
box('Attic accent horizontal rail',(37.46,-1.327,29.46),(38.93,-1.281,29.55),metal)
for (name,mat),(verts,faces) in parts.items():
    me=bpy.data.meshes.new(name)
    me.from_pydata(verts,[],faces);me.update()
    ob=bpy.data.objects.new(name,me)
    bpy.context.collection.objects.link(ob)
    me.materials.append(mat)
bpy.ops.export_scene.gltf(filepath=str(root/'br01-v5.glb'),export_format='GLB',export_texcoords=True,export_normals=True,export_extras=True)
