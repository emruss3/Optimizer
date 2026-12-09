"""Rebuild street-window optics on a registered placement mesh.

The plan supplies opening identity and wall datum. First-hit rays select real
glass polygons and measure the visible extent. Opaque wall-backed hits are
not converted into glass. Schedules, structure, trim and pane divisions are
untouched. Curtains and a recessed wall finish are presentation geometry only.
"""
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
import json
import math
import re
import sys

import bpy
from mathutils import Vector

FT = .3048
GLASS = re.compile(r'glas[sz]|glaz|transluc|tempered|vision', re.I)
NOT_GLASS = re.compile(r'gasket|trim|seal|frame|shutter|sill|shadow gap', re.I)
schedule, models, output, *flags = sys.argv[sys.argv.index('--')+1:]
schedule, models, output = map(Path, (schedule, models, output))
keep_revision = flags == ['--keep-revision']
if flags and not keep_revision:
    raise ValueError('Unrecognized glazing replay option')


def material(name, rgb, roughness, transmission=0):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    node=mat.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value=(*rgb,1)
    node.inputs['Roughness'].default_value=roughness
    node.inputs['IOR'].default_value=1.46
    node.inputs['Transmission Weight'].default_value=transmission
    return mat


def shape(name, points, faces, mat):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(c*FT for c in v) for v in points],[],faces)
    mesh.materials.append(mat)
    mesh.update()
    node=bpy.data.objects.new(name,mesh)
    node['presentationOnly']=True
    bpy.context.scene.collection.objects.link(node)
    return node


def transmission(mat):
    return max((n.inputs['Transmission Weight'].default_value
                for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED'), default=0) if mat.use_nodes else 0


def match(scene, deps, row):
    a,b,at=row['x1'],row['x2'],row['y']
    seen=defaultdict(list)
    for i in range(17):
        x=a+(b-a)*(.035+.93*i/16)
        for j in range(31):
            z=row['z']+row['height']*(.16+.79*j/30)
            origin=Vector((x,at-2.75,z))*FT
            ok,p,_,idx,node,_=scene.ray_cast(deps,origin,Vector((0,1,0)),distance=4.60*FT)
            if not ok or idx<0:
                continue
            poly=node.data.polygons[idx]
            mat=node.material_slots[poly.material_index].material
            if mat and GLASS.search(mat.name) and not NOT_GLASS.search(mat.name):
                seen[(node.name,mat.name)].append((tuple(p/FT),idx))
    return seen


def pane_geometry(name, mat, row, points):
    node=bpy.data.objects[name]
    a,b,at=row['x1'],row['x2'],row['y']
    m=node.matrix_world
    ys=[p[1] for p in points]
    zs=[p[2] for p in points]
    floor_z,height=row['z'],row['height']
    polygons=[]
    for poly in node.data.polygons:
        if node.material_slots[poly.material_index].material != mat:
            continue
        xyz=[tuple((m@node.data.vertices[id].co)/FT) for id in poly.vertices]
        x,y,z=[sum(v[k] for v in xyz)/len(xyz) for k in range(3)]
        if (a-.12<=x<=b+.12 and min(ys)-.26<=y<=max(ys)+.47
                and floor_z+.05<z<floor_z+height+.12
                and min(zs)-.75<=z<=max(zs)+.75):
            polygons.append(poly.index)
    return polygons


def backing(label,row,points,shade,linen):
    a,b=row['x1'],row['x2']
    direct=Vector((0,1,0))
    scene=bpy.context.scene
    dep=bpy.context.evaluated_depsgraph_get()
    c=max(p[1] for p in points)
    z=min(p[2] for p in points)-.38
    Z=max(p[2] for p in points)+.39
    # Confirm an unobstructed interior before adding any dressing. Other
    # openings and structural surfaces never get covered by a fake insert.
    guard=(b-a)*.18
    clear=0
    for x in (a+guard,(a+b)/2,b-guard):
        for h in (z+(Z-z)*.28,z+(Z-z)*.72):
            origin=Vector((x,c+.32,h))*FT
            ok,*_=scene.ray_cast(dep,origin,direct,distance=1.05*FT)
            clear+=not ok
    if clear<6:
        return False
    depth=c+2.40
    shape(label+' matte interior return',[(a,depth,z),(b,depth,z),(b,depth,Z),(a,depth,Z)],[(0,1,2,3)],shade)
    for u,v,phase in ((a+.08,a+guard,.4),(b-guard,b-.08,1.3)):
        points=[]; faces=[]
        for j in range(21):
            t=j/20
            x=u+(v-u)*t
            y=c+.80+.063*math.sin(t*math.tau*2+phase)
            points.extend(((x,y+.028,z),(x,y,Z)))
            if j:faces.append((2*j-2,2*j,2*j+1,2*j-1))
        shape(label+' recessed linen edge',points,faces,linen)
    return True


output.mkdir(parents=True,exist_ok=True)
review={}
for item in json.loads(schedule.read_text()):
    slug=item['slug']; prev=item['revision']; stem=f'{slug}-v{prev}'
    base=models/(stem+'.glb')
    if sha256(base.read_bytes()).hexdigest()!=item['sha256']:
        raise ValueError(f'Wrong baseline {base}')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(base))
    bpy.context.view_layer.update()
    scene=bpy.context.scene
    depth_material=material('Warm gray matte interior',(.26,.24,.21),.88)
    cloth=material('Soft woven linen',(.63,.57,.48),.85)
    clear=material('Clear street window glazing',(.94,.97,.95),.105,.94)
    receipt=[]
    edits=defaultdict(set)
    for row in item['openings']:
        if row['kind']!='window' or row['side']!='front' or row.get('axis','x')!='x':
            continue
        hits=match(scene,bpy.context.evaluated_depsgraph_get(),row)
        # A true glazing material here is already handled by its authored
        # generator, so leave that assembly intact.
        if any(transmission(bpy.data.materials[mat])>.7 for _,mat in hits):
            continue
        receive=[]
        for (node,material_name),samples in hits.items():
            points=[point for point,_ in samples]
            old=bpy.data.materials[material_name]
            polys=set(pane_geometry(node,old,row,points)) | {face for _,face in samples}
            if polys:
                edits[node].update(polys)
                receive.extend(points)
        if receive:
            label=f"L{row['i']+1} street window {row['index']+1}"
            dressed=backing(label,row,receive,depth_material,cloth)
            receipt.append({'level':row['i'],'opening':row['index'],'glassRays':len(receive),'interiorDepth':dressed})
    for name,polys in edits.items():
        node=bpy.data.objects[name]
        # Preserve any matching material on unscheduled doors and other sides.
        if node.data.users>1:
            node.data=node.data.copy()
        node.data.materials.append(clear)
        for pi in polys:
            node.data.polygons[pi].material_index=len(node.data.materials)-1
    if not edits:
        print(stem,'already transmissive or no unambiguous street glazing',flush=True)
        continue
    revision=int(prev)+(0 if keep_revision else 1)
    dest=output/f'{slug}-v{revision}.glb'
    if dest.resolve()==base.resolve():
        raise ValueError('Do not overwrite the baseline GLB')
    bpy.ops.export_scene.gltf(filepath=str(dest),export_format='GLB',export_extras=True)
    review[dest.stem]={'baseline':stem,'sha256':sha256(dest.read_bytes()).hexdigest(),'windows':receipt}
    print(dest.stem,'upgraded',len(receipt),'windows',flush=True)
(output/'clear-glazing-receipt.json').write_text(json.dumps(review,indent=2)+'\n')
