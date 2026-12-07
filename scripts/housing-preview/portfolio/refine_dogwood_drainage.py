"""Dogwood v6: connected formed gutter troughs, leader pipes and quieter glass.

Run blender -b --python-exit-code 1 --python refine_dogwood_drainage.py -- PLACEMENT_DIRECTORY.
All coordinates are in model feet; in/outlet placement does not change door or lot datums.
"""
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Vector

root = Path(sys.argv[sys.argv.index('--') + 1])
ft = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / 'mj01-v5.glb'))

drainage = bpy.data.materials.new('Dogwood satin charcoal coated aluminum')
drainage.use_nodes = True
surface = drainage.node_tree.nodes.get('Principled BSDF')
surface.inputs['Base Color'].default_value = (.095, .083, .069, 1)
surface.inputs['Metallic'].default_value = .32
surface.inputs['Roughness'].default_value = .35

def section_mesh(name, rows):
    # Index a single shared ring at every bend so neighboring runs cannot leave a gap.
    n = len(rows[0])
    faces = [tuple(range(n-1,-1,-1))]
    for i in range(len(rows) - 1):
        for j in range(n):
            k = (j+1)%n
            faces.append((i*n+j, i*n+k, (i+1)*n+k, (i+1)*n+j))
    offset = (len(rows)-1)*n
    faces.append(tuple(offset+i for i in range(n)))
    geo = bpy.data.meshes.new(name)
    geo.from_pydata([tuple(v*ft) for row in rows for v in row], [], faces)
    geo.update()
    ob = bpy.data.objects.new(name, geo)
    bpy.context.collection.objects.link(ob)
    geo.materials.append(drainage)
    # A watertight exported section is a useful regression for open/misaligned joins.
    from collections import Counter
    used = Counter(tuple(sorted((f[i],f[(i+1)%len(f)]))) for f in faces for i in range(len(f)))
    assert all(count == 2 for count in used.values()), name
    return ob

def gutter(name, coords):
    pts = [Vector(p) for p in coords]
    dirs = [(b-a).to_2d().normalized() for a,b in zip(pts,pts[1:])]
    # 5½-inch K-style open section with real channel, inner lip and return.
    shape = [(-.22,0),(-.22,-.42),(.12,-.42),(.20,-.35),(.24,-.14),(.24,0),
             (.195,0),(.195,-.14),(.155,-.31),(.105,-.367),(-.172,-.367),(-.172,0)]
    rows=[]
    for i,p in enumerate(pts):
        a=dirs[max(0,i-1)]
        b=dirs[min(i,len(dirs)-1)]
        side_a=Vector((-a.y,a.x,0))
        side_b=Vector((-b.y,b.x,0))
        miter=(side_a+side_b)/(1+side_a.dot(side_b))
        rows.append([p+miter*q+Vector((0,0,z)) for q,z in shape])
    section_mesh(name,rows)

def downspout(name, coords):
    pts=[Vector(p) for p in coords]
    dirs=[(b-a).normalized() for a,b in zip(pts,pts[1:])]
    rows=[]
    for i,p in enumerate(pts):
        a=dirs[max(0,i-1)]; b=dirs[min(len(dirs)-1,i)]
        mid=(a+b).normalized()
        side=Vector((1,0,0)) if abs(mid.x)<.8 else Vector((0,1,0))
        along=mid.cross(side).normalized()
        across=along.cross(mid).normalized()
        rows.append([p+across*x+along*y for x,y in [(-.11,-.125),(.11,-.125),(.11,.125),(-.11,.125)]])
    section_mesh(name,rows)

# Main roof hip has actual wraparound troughs with miters at rear.
# Runs stop at roof/valley changes rather than extending over gable rakes.
run=[(-.735,3.9,20.77),(-.735,44.64,20.69),(53.145,44.64,20.63),(53.145,3.9,20.55)]
gutter('Main hip connected rear and side K gutter',run)
downspout('Main hip southwest outlet with upper and lower offsets',
          [(-.735,4.08,20.48),(-.736,4.08,20.19),(-.18,4.08,19.49),(-.18,4.08,.83),(-.18,4.75,.49)])
downspout('Main hip southeast outlet with upper and lower offsets',
          [(53.145,4.08,20.24),(53.145,4.08,19.96),(52.60,4.08,19.28),(52.60,4.08,.83),(52.78,4.78,.52)])
gutter('Center valley eave catchment gutter',[(17.5,2.54,20.74),(29.56,2.54,20.67)])
downspout('Center valley conductor against garage return',
          [(29.44,2.54,20.37),(29.44,2.54,20.05),(29.88,2.56,19.48),(29.88,2.56,10.64),
           (30.04,1.11,10.30),(30.04,1.11,1.04),(29.85,.57,.62)])
gutter('Shed porch continuous fascia gutter',[(-.737,-4.35,9.61),(16.82,-4.54,9.54),(17.56,-4.54,9.53)])
downspout('Shed porch downspout against front pier',
          [(16.82,-4.54,9.23),(16.82,-4.54,8.95),(16.82,-4.23,8.52),
           (16.82,-4.23,.87),(16.82,-3.70,.44)])
for x,sign in [(17.78,-1),(27.61,1)]:
    gutter('Portico side channel',[(x,-4.55,9.69),(x,1.82,9.59)])
    downspout('Portico downspout behind arch pier',
              [(x,1.66,9.3),(x,1.66,9.0),(x-sign*.27,1.66,8.61),
               (x-sign*.27,1.66,.85),(x-sign*.27,.86,.48)])

# More natural depth cues in the existing material, with varied reflection silhouettes
# instead of the repeating high-contrast pinnacles of the older procedural map.
glass=next(m for m in bpy.data.materials if m.name.startswith('Clear reflective glazing'))
p=next(n for n in glass.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
p.inputs['Roughness'].default_value=.173
p.inputs['Metallic'].default_value=.10
p.inputs['Coat Weight'].default_value=.16
p.inputs['Coat Roughness'].default_value=.21
tex=next(n for n in glass.node_tree.nodes if n.type=='TEX_IMAGE')
image=bpy.data.images.new('Dogwood diffuse tree line and interior glazing',256,256,alpha=False)
rng=random.Random(6790)
trees=[(rng.random(),rng.uniform(.047,.123),rng.uniform(.26,.44)) for _ in range(29)]
rgba=[]
for j in range(256):
    y=j/255
    for i in range(256):
        x=i/255
        distant=.24+.027*math.sin(24*x)+.021*math.sin(40*x+.8)
        for center,width,top in trees:
            k=(x-center)/width
            if abs(k)<1:
                distant=max(distant,top-.13*k*k)
        silhouette=distant+math.sin(x*229+y*51)*.006+math.sin(x*143+1.1)*.008
        sky=max(0,min(1,(y-silhouette)*14))
        sheen=.024*math.sin(x*24+y*3.1)+rng.uniform(-.007,.007)
        interior=.025*(1-sky)*max(0, math.sin(x*19.2+y*3.6))
        rgba.extend((.126+.33*sky+sheen+interior,.167+.36*sky+sheen+interior,.14+.415*sky+sheen,1))
image.pixels.foreach_set(rgba)
image.pack()
tex.image=image
# Batch this small drainage family without baking it into unrelated façade materials.
objs=[o for o in bpy.context.scene.objects if o.type=='MESH' and drainage in list(o.data.materials)]
bpy.ops.object.select_all(action='DESELECT')
for ob in objs:ob.select_set(True)
bpy.context.view_layer.objects.active=objs[0]
bpy.ops.object.join()
bpy.context.object.name='Dogwood · continuous gutter troughs and leaders'
points=[o.matrix_world @ v.co / ft for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
print('BOUNDS FT:',[[round(f(q[i] for q in points),4) for i in range(3)] for f in (min,max)],flush=True)
bpy.ops.export_scene.gltf(filepath=str(root/'mj01-v6.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
