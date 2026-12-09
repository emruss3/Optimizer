"""Hardeman's plumb-wall review, based on its exact published v2 and v4 assets.

blender -b --python-exit-code 1 --python rebuild_hardeman_plumb.py -- PLACEMENT_DIR OUTPUT_DIR
No catalog pointers are changed. Proves the inverse against v2 in world space,
preserves v4 textures and off-scope geometry, and independently reimports v5.
"""
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import kdtree

FT = .3048
EPS_FT = .001
V2_SHA = 'fe42d77ba1e7d36c43af2a76cd429bc80d734bb42b9f6047620e4456e9a06979'
V4_SHA = '672b06a01119ef40d8af117365133b34a2fefd102a6220a7a750e5fd81d7949c'
TARGETS = ('Traditional two-story square front', 'Traditional two-story square front side jamb',
           'Traditional two-story square front window glazing.001',
           'Traditional two-story square front frame mullion.003',
           'Inset upper reveal and header shadow', 'Shutter relief',
           'Traditional two-story square hipped slope', 'Attic inset panel louvre')
SILL = 'Depth geometry • Hardeman painted square millwork'
GUTTER = 'Coordinated gutter channels'
WALL = TARGETS[0]

def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def get_objects(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    return {o.name:o for o in bpy.context.scene.objects if o.type=='MESH'}

def world(obj):
    return [obj.matrix_world@v.co/FT for v in obj.data.vertices]

def nearest_error(points, target):
    tree=kdtree.KDTree(len(target))
    for i,v in enumerate(target):
        tree.insert(v,i)
    tree.balance()
    return max(tree.find(p)[2] for p in points)

def ramp(t,a,b):
    return min(1,max(0,(t-a)/(b-a)))

def restore_y(x,y,z):
    # Hardeman's documented v3 transformation:
    # y' = y - s * (1 - ramp(y, a, b)).
    s=1.36*ramp(x,10.35,12.28)*ramp(z,14.65,16.27)
    a,b=-.17,3.7
    if y<=a-s:return y+s
    if y>=b:return y
    return (y+s*b/(b-a))/(1+s/(b-a))

def wide_wall_lean(obj):
    vs=world(obj);result=[]
    for face in obj.data.polygons:
        pts=[vs[i] for i in face.vertices]
        n=(pts[1]-pts[0]).cross(pts[2]-pts[0])
        for k in range(2,len(pts)-1):
            n+=(pts[k]-pts[0]).cross(pts[k+1]-pts[0])
        if n.length*FT*FT*.5<.35 or (max(p.z for p in pts)-min(p.z for p in pts))*FT<.65:
            continue
        angle=math.degrees(math.asin(min(1,abs(n.z/n.length))))
        if .5<angle<=45:
            result.append(angle)
    return result

def spans(meshes):
    points=[p for pp in meshes.values() for p in pp]
    return [[float(fn(v[a] for v in points)) for a in range(3)] for fn in (min,max)]

def update(obj,fn):
    inv=obj.matrix_world.inverted()
    moved=0
    for v,p in zip(obj.data.vertices,world(obj)):
        y=fn(*p)
        if abs(y-p.y)<.00005:continue
        p.y=y;v.co=inv@(p*FT);moved+=1
    if moved and obj.data.has_custom_normals:
        obj.data.normals_split_custom_set([(0,0,0)]*len(obj.data.loops))
    obj.data.update()
    return moved

def sill_y(x,y,z):
    # The right upper sill was added after the legacy displacement and follows
    # the displaced wall. Move this entire boxed sill rigidly, not its faces.
    return y+1.36 if 16.45<=x<=23.99 and -1.88<=y<=-1.33 and 16.41<=z<=16.64 else y

def gutter_y(x,y,z):
    # Match the restored high east hip eave. The trough's longitudinal sides
    # remain connected to these same endpoint vertices; no downspout moves.
    return y+1.36 if 31.3<x<32.1 and abs(y+1.99)<.002 and 23.25<z<23.65 else y

def main(root,out):
    v2,v4=(root/f'fr02-v{v}.glb' for v in (2,4))
    assert digest(v2)==V2_SHA and digest(v4)==V4_SHA,'unexpected placement inputs'
    out.mkdir(parents=True,exist_ok=True)
    original=get_objects(v2)
    original_xyz={name:world(original[name]) for name in TARGETS}
    objects=get_objects(v4)
    before={n:world(o) for n,o in objects.items()}
    material_slots={n:tuple(m.name for m in o.data.materials) for n,o in objects.items()}
    before_flags=wide_wall_lean(objects[WALL])
    assert len(before_flags)==19 and max(before_flags)>17
    moved={name:update(objects[name],restore_y) for name in TARGETS}
    assert all(moved.values()),moved
    errors={name:nearest_error(world(objects[name]),original_xyz[name]) for name in TARGETS}
    assert max(errors.values())<.0001,errors
    # Require both features to be found exactly, so newer revisions cannot
    # silently detach the wall, millwork and rainwater accessories.
    moved[SILL]=update(objects[SILL],sill_y)
    moved[GUTTER]=update(objects[GUTTER],gutter_y)
    assert moved[SILL]==24 and moved[GUTTER]==54,moved
    expected={n:world(o) for n,o in objects.items()}
    before_bounds,after_bounds=spans(before),spans(expected)
    # The front stoop, alley garage and maximum envelope are not part of the
    # repair. Roof-height assessments use the model envelope, not a listing.
    assert max(abs(a-b) for p,q in zip(before_bounds,after_bounds) for a,b in zip(p,q))<EPS_FT
    candidate=out/'fr02-v5.glb'
    bpy.ops.export_scene.gltf(filepath=str(candidate),export_format='GLB',export_texcoords=True,export_normals=True)
    exported=get_objects(candidate)
    assert set(exported)==set(before)
    drift={}
    for n,o in exported.items():
        points=world(o)
        for a,b in ((points,expected[n]),(expected[n],points)):
            delta=nearest_error(a,b)
            if delta>=EPS_FT:raise AssertionError((n,'GLB export drift',delta))
        if n not in moved:
            drift[n]=max(nearest_error(points,before[n]),nearest_error(before[n],points))
        assert tuple(m.name for m in o.data.materials)==material_slots[n],n
    after_flags=wide_wall_lean(exported[WALL])
    assert not after_flags,after_flags
    gates={'unchangedMeshObjects':len(drift),'maxDriftFt':max(drift.values()),
           'envelopeFeet':after_bounds,'broadLeaningFacesBefore':len(before_flags),
           'broadLeaningFacesAfter':len(after_flags),'maxBeforeLeanDegrees':max(before_flags)}
    a={'study':'Hardeman Revival · plumb-wall candidate','inputV2':V2_SHA,'inputV4':V4_SHA,
       'candidateSha256':digest(candidate),'movedVertices':moved,'sourceRestorationErrorFt':errors,
       'geometryGates':gates,
       'scope':'Existing placement exterior. The existing porch, rear garage and thresholds are unchanged. No independently registered Hardeman floor plan or IFC was part of these inputs.'}
    (out/'Hardeman_Audit.json').write_text(json.dumps(a,indent=2)+'\n')
    print('HARDEMAN',json.dumps(gates))

if __name__=='__main__':
    args=sys.argv[sys.argv.index('--')+1:]
    if len(args)!=2:raise SystemExit('Expected PLACEMENT_DIR OUTPUT_DIR')
    main(*map(Path,args))
