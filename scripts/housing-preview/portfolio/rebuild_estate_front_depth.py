"""Build tangible street-facing projections while preserving the modeled shell and parking.

blender -b --python-exit-code 1 --python rebuild_estate_front_depth.py -- PLACEMENT_DIR br01|br02
Coordinates in local model feet. V2 doors, garage court, floor area and anchors
are retained. The additions are modeled as solids, not shadow masks.
"""
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

root, slug = sys.argv[sys.argv.index('--') + 1:]
root = Path(root)
assert slug in ('br01', 'br02')
FT = .3048
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / f'{slug}-v2.glb'))

def mat(name, color, rough=.64, metallic=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metallic
    return m

stone = mat('Sawn warm white limestone', (.64,.61,.54), .76)
stone_shade = mat('Carved limestone return', (.53,.50,.445), .78)
dark = mat('Lead gray standing seam', (.081,.077,.069), .46, .29)
bronze = mat('Front aged blackened bronze', (.045,.037,.028), .38, .55)
oak = mat('Quarter-sawn oak ceiling', (.32,.19,.098), .60)
light = mat('Opal glass lamp', (.81,.75,.59), .25)
light.node_tree.nodes.get('Principled BSDF').inputs['Emission Color'].default_value = (.66,.47,.26,1)
light.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value = .22

def mesh(name, points, faces, m):
    data=bpy.data.meshes.new(name)
    data.from_pydata([tuple(v*FT for v in p) for p in points], [], faces)
    data.update()
    o=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(o)
    o.data.materials.append(m)
    return o

boxfaces=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]

def box(name, bounds, m):
    x,y,z,X,Y,Z=bounds
    return mesh(name,[(a,b,c) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]],boxfaces,m)

def shed(name, x, X, front, back, eave, rise, fascia=0.42, seam=True):
    bottom=[(x,front,eave),(X,front,eave),(X,back,eave+rise),(x,back,eave+rise)]
    mesh(name+' sloping roof solid',bottom+[(a,b,z+.16) for a,b,z in bottom],boxfaces,dark)
    box(name+' fascia', (x,front-.08,eave-fascia,X,front+.14,eave+.08), stone)
    if seam:
        for i in range(1,math.ceil((X-x)/1.55)):
            a=x+i*((X-x)/math.ceil((X-x)/1.55))
            vertices=[(a-.032,front,eave+.16),(a+.032,front,eave+.16),
               (a+.032,back,eave+rise+.16),(a-.032,back,eave+rise+.16)]
            mesh(name+' standing seam',vertices+[(u,v,z+.07) for u,v,z in vertices],boxfaces,dark)

def architrave(name, x, X, plane, z, Z, front, band=.52, sill=None):
    # Describe the layered return around the existing, unmoved aperture.
    for a,A in ((x-band,x-.035),(X+.035,X+band)):
        box(name+' deep limestone jamb',(a,front,z,A,plane+.07,Z),stone)
        trim_x = A-.09 if a<x else a
        box(name+' inner rebate',(trim_x,front-.016,z,trim_x+.09,front+.16,Z),stone_shade)
    slab_z=z-.43 if sill is None else sill
    box(name+' lower projecting sill',(x-band-.1,front-.15,slab_z,X+band+.1,plane+.085,z),stone)
    box(name+' lintel',(x-band,front,Z,X+band,plane+.07,Z+band),stone)
    box(name+' lintel drip',(x-band-.10,front-.12,Z+band-.105,X+band+.10,plane+.11,Z+band+.035),stone_shade)
    assert plane-front >= .59, name

def post(name,x,y,base,top,side=.45):
    box(name+' plinth',(x-side*.83,y-side*.83,base,x+side*.83,y+side*.83,base+.42),stone_shade)
    box(name+' shaft',(x-side*.51,y-side*.51,base+.42,x+side*.51,y+side*.51,top-.3),stone)
    box(name+' capital',(x-side*.78,y-side*.78,top-.31,x+side*.78,y+side*.78,top),stone)

def sconces(name, xs, y, z):
    for x in xs:
        box(name+' backplate',(x-.19,y-.10,z-.39,x+.19,y+.05,z+.41),bronze)
        box(name+' lamp glass',(x-.12,y-.43,z-.29,x+.12,y-.11,z+.29),light)
        for a in (x-.16,x+.11):
            box(name+' lantern side',(a,y-.47,z-.33,a+.05,y-.11,z+.34),bronze)
        for step in (-.34,.31):
            box(name+' lantern bar',(x-.16,y-.46,z+step,x+.16,y-.10,z+step+.04),bronze)

def reclaim_color(name, kind, rough, metal):
    m=bpy.data.materials.get(name)
    if not m:
        return
    b=m.node_tree.nodes.get('Principled BSDF')
    for link in list(b.inputs['Base Color'].links):
        m.node_tree.links.remove(link)
    b.inputs['Base Color'].default_value=(*kind,1)
    b.inputs['Roughness'].default_value=rough
    b.inputs['Metallic'].default_value=metal

if slug=='br01':
    # The Witherspoon reference has a proud stone bay above a shaded living
    # row, separate from the front-door hood and the glazed stair tower.
    architrave('Lockwood living limestone surround',5.86,15.94,.01,2.03,9.89,-1.43,.44)
    shed('Lockwood living drip roof',4.7,17.06,-1.66,.32,10.13,.45,.28)
    architrave('Lockwood great room deep recess',27.61,39.34,-.87,1.98,10.16,-2.27,.48)
    architrave('Lockwood upper projecting stone bay',27.61,40.34,-.87,15.75,23.62,-2.59,.43)
    box('Lockwood upper bay belly',(27.1,-2.59,10.72,40.78,-.95,15.75),stone)
    box('Lockwood upper bay lower drip',(27.06,-2.73,10.52,40.83,-.88,10.73),stone_shade)
    shed('Lockwood stacked upper cap',26.85,41.04,-2.78,-.71,24.00,.36,.29)
    shed('Lockwood covered doorway',41.75,49.30,-4.31,-.63,10.28,.59,.47)
    for x in (42.23,48.9):
        post('Lockwood limestone porch support',x,-3.85,.78,9.83,.44)
    box('Lockwood covered doorway wood soffit',(42.25,-4.16,9.80,48.9,-.86,9.88),oak)
    sconces('Lockwood entrance sconces',(41.99,48.64),-1.02,6.53)
    for z in (1.12,12.83,22.33):
        box('Lockwood glazed gallery stone crosspiece',(52.85,1.45,z,62.3,2.25,z+.14),stone)
    reclaim_color('Lockwood clear shaded glazing',(.08,.136,.158),.18,.22)

else:
    # The three gable cheeks are built into the existing steep roof rather
    # than reading as flush triangular marks above their respective rooms.
    # Eaves lead the brick datum by at least 2.9 ft, with solid tapered tiles.
    for i,(x,c,X) in enumerate(((39.80,43.88,47.96),(49.37,53.45,57.53),(60.17,64.25,68.33)),1):
        front,back=1.67,8.75
        for a,A,za,zA in ((x,c,25.56,30.33),(c,X,30.33,25.56)):
            foot=[(a,front,za),(A,front,zA),(A,back,zA),(a,back,za)]
            mesh(f'Harpeth dormer {i} extended slate plane',foot+[(u,v,z+.23) for u,v,z in foot],boxfaces,dark)
            u=Vector((a,front-.07,za-.10));v=Vector((A,front-.07,zA-.10))
            q=Vector((-(v-u).z,0,(v-u).x)).normalized()*.28
            points=[p for off in (0,.23) for p in (u-q+Vector((0,off,0)),v-q+Vector((0,off,0)),v+q+Vector((0,off,0)),u+q+Vector((0,off,0)))]
            mesh(f'Harpeth dormer {i} deep rake fascia',points,boxfaces,stone)
        # New forward planes return to the roof rather than leaving a paper thin face.
        tri=[(x+.36,front+.16,25.44),(X-.36,front+.16,25.44),(c,front+.16,29.96)]
        points=tri+[(a,5.12,z) for a,_,z in tri]
        mesh(f'Harpeth dormer {i} solid projecting gable cheek',points,[(2,1,0),(3,4,5),(0,1,4,3),(1,2,5,4),(2,0,3,5)],stone)
        for row,z in enumerate((26.2,26.8,27.42)):
            for cell in range(3-row):
                a=c+(cell-(2-row)*.5)*.51
                box('Harpeth gable grille shadow block',(a-.11,front+.105,z,a+.11,front+.16,z+.19),bronze)
    upper=[(41.84,46.89),(50.56,55.84),(61.61,67.04)]
    for i,(a,b) in enumerate(upper):
        architrave(f'Harpeth upper window {i+1} limestone depth',a,b,5.05,17.4,26.04,4.01,.34)
        shelfFront=3.38
        box(f'Harpeth upper {i+1} window sill apron',(a-.54,shelfFront,16.62,b+.54,5.08,17.12),stone)
        box(f'Harpeth upper {i+1} window sill coping',(a-.61,shelfFront-.09,17.12,b+.61,5.10,17.36),stone_shade)
    shed('Harpeth entrance deep portico',46.85,59.86,.74,5.18,10.81,.73,.52)
    box('Harpeth entry paneled soffit',(47.4,.93,10.22,59.05,5.04,10.32),oak)
    post('Harpeth portico limestone pier west',47.98,1.48,1.44,10.27,.50)
    post('Harpeth portico limestone pier east',58.66,1.48,1.44,10.27,.50)
    sconces('Harpeth recessed entry lanterns',(48.08,58.27),4.91,6.67)
    for l,r,y,z,Z,label in [(4.66,8.84,7,2.88,10.03,'guest wing'),(30.16,34.14,1.8,3.01,11.95,'breakfast wing'),
        (73.06,76.94,1.45,3.32,12.26,'right wing west'),(81.86,85.84,1.45,3.32,12.26,'right wing east')]:
        architrave('Harpeth '+label+' stone returns',l,r,y,z,Z,max(.57,y-.88),.32)
    reclaim_color('glass',(.081,.123,.145),.19,.21)

bpy.ops.export_scene.gltf(filepath=str(root / f'{slug}-v3.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
