"""Read-only exterior-wall inclination audit for named meshes in released placement GLBs.

Run: blender -b -t 2 --python-exit-code 1 --python audit_wall_plumb.py -- /path/to/placement output.json
The audit checks identified facade panels, not unnamed geometry or source-photo fidelity.
"""
import argparse
import hashlib
import json
import math
import re
import sys
from pathlib import Path
import bpy

RELEASES = ('br01-v5','br02-v5','fr01-v5','fr02-v5','ga01-v4','ga02-v4',
            'gh01-v7','gh02-v8','mj01-v7','mj02-v4')
# Placement assets predate semantic per-face tags. Use the authoring names,
# and do not count glazing, trim profiles, interior planes or roof surfaces.
SKIP=re.compile(r'shadow|interior|strap|glass|glazing|fascia|frame|shutter|soffit|roof|gutter',re.I)
WALL=re.compile(r'^Exterior wall\b|\bwall(?: return)?(?:\.\d+)?$|(?<!door )\bfront(?:\.\d+)?$|\bsiding\b.*solid side detailing|\bgable (?:face|siding|facing)(?:\.\d+)?$',re.I)
MIN_AREA=.035  # square metres; bevels and millwork need separate tolerances
MAX_LEAN_DEG=.5

def review(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path))
    count=0;panels=[];flags=[]
    for ob in bpy.context.scene.objects:
        if ob.type!='MESH' or SKIP.search(ob.name) or not WALL.search(ob.name):
            continue
        v=[ob.matrix_world@p.co for p in ob.data.vertices]
        normals=[]
        for face in ob.data.polygons:
            # The assets use metres; calculate a world-space area vector.
            pts=[v[i] for i in face.vertices]
            if len(pts)<3:continue
            u=(pts[1]-pts[0]).cross(pts[2]-pts[0])
            for k in range(2,len(pts)-1):
                u+=(pts[k]-pts[0]).cross(pts[k+1]-pts[0])
            area=u.length*.5
            if area<MIN_AREA:continue
            z=abs(u.z/u.length)
            if z>.9998:continue  # top/bottom caps on thick wall parts
            angle=math.degrees(math.asin(min(z,1)))
            normals.append(angle)
            if angle>MAX_LEAN_DEG:
                height=max(p.z for p in pts)-min(p.z for p in pts)
                flags.append({'object':ob.name,'face':face.index,'areaM2':round(area,4),'leanDeg':round(angle,4),
                              'heightM':round(height,4),'broadFacadeCandidate':area>=.35 and height>=.65 and angle<=45})
        if normals:
            panels.append(ob.name);count+=len(normals)
    if not count:
        raise AssertionError(f'No identified exterior-wall faces in {path.name}')
    return {'file':path.name,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),
            'namedMeshes':panels,'testedFaces':count,'potentiallyLeaningFaces':flags}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('root',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--models',nargs='+',default=RELEASES)
    args=p.parse_args(sys.argv[sys.argv.index('--')+1:])
    root,out=args.root,args.out
    result={k:review(root/(k+'.glb')) for k in args.models}
    out.write_text(json.dumps({'limitDeg':MAX_LEAN_DEG,'assets':result},indent=2)+'\n')
    for k,r in result.items():
        print(k,len(r['namedMeshes']),r['testedFaces'],len(r['potentiallyLeaningFaces']))
