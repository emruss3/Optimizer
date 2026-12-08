"""Targeted street-elevation pass over the five published placement meshes.

The original shell, thresholds, and conditioned plates stay in the exact
placement coordinate system. New detail is outside the heated envelope.
"""
from pathlib import Path
import json
import sys
import bpy
from mathutils import Vector

root, specs = map(Path,sys.argv[sys.argv.index('--')+1:])
specs=json.loads(specs.read_text())
FT=.3048
FACES=((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
def get(name):
    return bpy.data.materials[name]

def box(name,x,y,z,X,Y,Z,material):
    assert x<X and y<Y and z<Z,name
    points=[(a*FT,b*FT,c*FT) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))]
    m=bpy.data.meshes.new(name)
    m.from_pydata(points,[],FACES)
    m.update()
    o=bpy.data.objects.new(name,m)
    bpy.context.collection.objects.link(o)
    m.materials.append(material)
    return o

def finish(name,rgb,rough=.62,metal=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*rgb,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    return m

def surround(name,l,r,y,sill,head,stone,metal):
    for a,b in ((l-.32,l-.03),(r+.03,r+.32)):
        box(name+' deep cut jamb',a,y-.35,sill-.15,b,y+.10,head+.07,stone)
    box(name+' bevel shadow sill',l-.43,y-.49,sill-.27,r+.43,y+.08,sill-.03,stone)
    box(name+' limestone head',l-.35,y-.34,head,r+.35,y+.11,head+.34,stone)
    box(name+' drip edge',l-.43,y-.44,head+.30,r+.43,y+.09,head+.39,metal)

def refine(slug):
    if slug=='br01':
        stone=finish('Lockwood hand-honed mineral cast',(.72,.674,.59))
        metal=get('Front aged blackened bronze')
        surround('Lockwood west living surround',5.86,15.94,0,2.17,9.55,stone,metal)
        # Existing glazing spans two levels. These jambs and the mullion are
        # bronze frames, not extra windows or a solid wall across the glass.
        for x in (52.90,57.46,62.03):
            box('Lockwood gallery projecting bronze upright',x,1.29,1.26,x+.12,1.60,22.37,metal)
        box('Lockwood gallery limestone canopy cap',52.80,1.14,22.47,62.38,2.28,22.79,stone)
        box('Lockwood gallery canopy folded drip',52.76,1.07,22.73,62.42,2.27,22.81,metal)
        box('Lockwood entry limestone entablature',42.09,-1.42,10.13,48.49,-.74,10.49,stone)
    if slug=='br02':
        stone=finish('Harpeth pale carved dormer limestone',(.70,.645,.55))
        metal=get('Harpeth graphite iron windows')
        for i,(l,r) in enumerate(((41.84,46.89),(50.56,55.84),(61.61,67.04)),1):
            surround(f'Harpeth dormer {i} raised stone dressings',l,r,4.84,16.10,24.60,stone,metal)
        for i,(l,r,y) in enumerate(((30.16,34.14,1.8),(73.06,76.94,1.45),(81.86,85.84,1.45)),1):
            box(f'Harpeth low wing coursed cill {i}',l-.34,y-.42,2.93,r+.34,y+.07,3.17,stone)
    if slug=='gh01':
        # Flatten only the upper connector roof silhouette around the actual
        # eave. Retain its occupied level, windows, gutter datum and bearings.
        for o in bpy.context.scene.objects:
            if o.type!='MESH' or not o.name.startswith(('Set-back two-storey connector roof','Set-back two-storey connector blind gable')):
                continue
            for v in o.data.vertices:
                q=o.matrix_world@v.co
                q.z=min(q.z,20.54*FT)+max(0,q.z-20.54*FT)*.285
                v.co=o.matrix_world.inverted()@q
            o.data.update()
        stone=finish('Warwick ivory tooled limestone architrave',(.69,.629,.53))
        metal=get('darkbronze')
        surround('Warwick west upper stone aperture',7.05,13.1,0,13.15,19.10,stone,metal)
        box('Warwick connector lead cover over street eave',27.52,15.84,20.57,55.08,16.13,20.73,metal)
    if slug=='gh02':
        mineral=finish('Belmont warm board-formed mineral frame',(.59,.535,.449),.7)
        reveal=finish('Belmont recessed charcoal shadow joint',(.052,.053,.054),.55,.22)
        timber=get('Belmont longitudinal honey timber above terrace')
        for o in bpy.context.scene.objects:
            if o.name.startswith(('Cantilevered concrete terrace nose','Terrace frame spandrel','Recessed terrace mineral jamb')):
                o.data.materials[0]=mineral
        for a,b in ((-.18,1.00),(36,37.18)):
            box('Belmont forward portal pier',a,-.18,10.98,b,.08,21.43,mineral)
        box('Belmont full-width upper slab reveal',-.18,-.19,21.22,37.18,-.015,21.33,reveal)
        box('Belmont straight lower frame face',-.18,-.17,10.52,37.18,-.014,10.96,mineral)
        # Battens carry actual ceiling relief. Avoid the downlight strip and
        # leave the head clearance and original glazing unobstructed.
        for i in range(21):
            x=1.18+i*1.72
            box('Belmont terrace cedar soffit batten',x,.11,20.16,x+.093,1.53,20.32,timber)
    if slug=='fr01':
        cream=finish('Conar ivory shaped porch joinery',(.76,.70,.60))
        roof=get('Conar forged fascia shadow drip')
        # Continued porch beam and deep fascia on the corner elevation.
        box('Conar street porch profiled fascia',24.88,-9.49,11.87,51.88,-9.18,12.21,cream)
        box('Conar corner porch return fascia',51.64,-9.43,11.86,51.90,6.39,12.20,cream)
        box('Conar slim porch beam shadow line',24.87,-9.515,12.14,51.9,-9.42,12.21,roof)
        for x,y in ((25.14,-9.09),(51.86,-9.09),(51.86,-1.84),(51.86,6.11)):
            box('Conar wrapped porch plinth',x-.35,y-.35,1.78,x+.35,y+.35,2.48,cream)
            box('Conar raised square column capital',x-.39,y-.39,11.03,x+.39,y+.39,11.91,cream)
        surround('Conar front dining bay frame',6.16,12.14,0,2.67,9.52,cream,roof)

for slug,v in specs.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/f'{slug}-v{v["prior"]}.glb'))
    refine(slug)
    scene=bpy.context.scene
    if 'planFingerprint' in v:
        scene['coordinatedPlanFingerprint']=v['planFingerprint']
    bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v{v["next"]}.glb'),export_format='GLB',
        export_texcoords=True,export_normals=True,export_extras=True)
