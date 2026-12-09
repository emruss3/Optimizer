"""Generate connected cross-gables from a reviewed roof profile, in model feet.

blender -b --python-exit-code 1 --python build_cross_gable_roof.py -- PROFILE SOURCE.glb OUTPUT.glb
The profile contains exterior landmarks and their registered source-mesh
coordinates. This stage does not infer hidden geometry or move floor plans.
"""
from hashlib import sha256
import json
from pathlib import Path
import sys

FT = .3048


def solve(profile):
    """Solve the host cutout, shared valley and ridge edges, and wall returns."""
    left, right = profile['host']['x']
    eave_y, ridge_y = profile['host']['y']
    eave_z, ridge_z = profile['host']['z']
    if not left < right or not eave_y < ridge_y or not eave_z < ridge_z:
        raise ValueError('Host must be a single rising roof plane')
    host = lambda y: eave_z + (ridge_z-eave_z)*(y-eave_y)/(ridge_y-eave_y)
    front = [(left, eave_y, eave_z)]
    sheets, joins = {}, []
    if len({g['id'] for g in profile['gables']})!=len(profile['gables']):
        raise ValueError('Duplicate gable ID')
    for g in sorted(profile['gables'], key=lambda g: g['center']):
        name = g['id']
        x, span, peak = g['center'], g['halfSpan'], g['peakZ']
        nose, wall_y = g['frontY'], g['wallY']
        inset, foot, head = g['wallInset'], g['wallEaveZ'], g['wallPeakZ']
        start, end = x-span, x+span
        if not (front[-1][0] < start < end < right and nose < wall_y <= eave_y
                and .0 < inset < span and foot < eave_z and head < peak < ridge_z
                and head > foot and eave_z < peak):
            raise ValueError(f'{name} crosses another roof or misses its host wall')
        tie_y = eave_y+(ridge_y-eave_y)*(peak-eave_z)/(ridge_z-eave_z)
        tie, crest = (x,tie_y,peak), (x,nose,peak)
        wall_crest = (x,wall_y,head)
        front.extend([(start,eave_y,eave_z),tie,(end,eave_y,eave_z)])
        halves = []
        for side, xx, sign in [('West',start,1),('East',end,-1)]:
            a,b=(xx,nose,eave_z),(xx,eave_y,eave_z)
            wall_foot=(xx+sign*inset,wall_y,foot)
            fa,fb=(xx,nose,foot),(x,nose,head)
            roof,fascia,soffit=[f'{name} {side} {k}' for k in ('slate','fascia','soffit')]
            root=f'{name} {side} side return'
            if sign == 1:
                sheets[roof]=[a,crest,tie,b]
                sheets[fascia]=[a,fa,fb,crest]
                sheets[soffit]=[fa,wall_foot,wall_crest,fb]
                sheets[root]=[a,fa,(xx,wall_y,foot),b]
            else:
                sheets[roof]=[b,tie,crest,a]
                sheets[fascia]=[crest,fb,fa,a]
                sheets[soffit]=[fb,wall_crest,wall_foot,fa]
                sheets[root]=[b,(xx,wall_y,foot),fa,a]
            joins.extend([(roof,'Host main front slate',b,tie,'valley'),
                          (roof,fascia,a,crest,'roof-to-fascia'),
                          (fascia,soffit,fa,fb,'fascia-to-soffit'),
                          (soffit,g['wallNode'],wall_foot,wall_crest,'soffit-to-plumb-wall')])
            halves.append(roof)
        joins.append((*halves,crest,tie,'dormer ridge'))
    front.append((right,eave_y,eave_z))
    host_quads=[]
    for a,b in zip(front,front[1:]):
        host_quads.append([a,b,(b[0],ridge_y,ridge_z),(a[0],ridge_y,ridge_z)])
    assert all(abs(host(p[1])-p[2])<1e-9 for p in front)
    return sheets, host_quads, joins


def generate(profile, source, output):
    import bpy
    import bmesh

    if sha256(source.read_bytes()).hexdigest()!=profile['sourceSha256']:
        raise ValueError('Profile does not match the source mesh')
    sheets, host_quads, joins=solve(profile)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    host=profile['host']
    roof=bpy.data.objects[host['mesh']]
    slate=roof.data.materials[0]
    trim=bpy.data.materials[profile['fasciaMaterial']]
    soffit=bpy.data.materials.new('Painted muted ivory soffit')
    soffit.diffuse_color=(.68,.65,.585,1)

    def world(o,v):
        return (o.matrix_world@v.co)/FT

    left,right=host['x']
    y0,y1=host['y']
    z0,z1=host['z']
    def old_host(x,y,z):
        return (left-.004<=x<=right+.004 and y0-.004<=y<=y1+.004
                 and abs(z-(z0+(z1-z0)*(y-y0)/(y1-y0)))<.004)
    def old_dormer(x,y,z):
        y_low,y_high=profile['legacyDormerBand']['y']
        z_low,z_high=profile['legacyDormerBand']['z']
        return (y_low<=y<=y_high and z_low<=z<=z_high and
                any(abs(x-g['center'])<=g['halfSpan']+.008 for g in profile['gables']))
    bm=bmesh.new(); bm.from_mesh(roof.data)
    obsolete=[f for f in bm.faces if any(all(check(*world(roof,v)) for v in f.verts)
                                          for check in (old_host,old_dormer))]
    if len(obsolete)!=profile['expectedLegacyFaces']:
        raise ValueError(f'Unexpected legacy roof topology ({len(obsolete)} faces)')
    bmesh.ops.delete(bm,geom=obsolete,context='FACES')
    bm.to_mesh(roof.data); bm.free()
    for obj in tuple(bpy.context.scene.objects):
        if any(obj.name.startswith(g['id']+' '+suffix)
               for g in profile['gables'] for suffix in ('extended slate plane','deep rake fascia')):
            bpy.data.objects.remove(obj,do_unlink=True)

    def mesh(name, pieces, material):
        # Weld repeated seam coordinates before GLB serialization.
        points=list(dict.fromkeys(v for p in pieces for v in p))
        d=bpy.data.meshes.new(name)
        d.from_pydata([tuple(c*FT for c in p) for p in points],[],
                      [[points.index(v) for v in q] for q in pieces])
        d.update()
        layer=d.uv_layers.new()
        for i,loop in enumerate(d.loops):
            x,y,z=points[loop.vertex_index]
            layer.data[i].uv=(x/5,(y+z*.38)/5)
        o=bpy.data.objects.new(name,d)
        bpy.context.collection.objects.link(o)
        o.data.materials.append(material)
        return o
    mesh('Host main front slate',host_quads,slate)
    for name,coords in sheets.items():
        material=slate if name.endswith(' slate') else (trim if name.endswith(' fascia') else soffit)
        mesh(name,[coords],material)
    bpy.ops.export_scene.gltf(filepath=str(output),export_format='GLB',export_extras=True,export_normals=True,export_texcoords=True)
    output.with_suffix('.roof.json').write_text(json.dumps({'sourceSha256':profile['sourceSha256'],
        'meshSha256':sha256(output.read_bytes()).hexdigest(),'joins':joins,'host':host,
        'legacyFacesRemoved':len(obsolete),'scope':profile['scope']},indent=2)+'\n')


if __name__=='__main__':
    profile,source,output=map(Path,sys.argv[sys.argv.index('--')+1:])
    generate(json.loads(profile.read_text()),source,output)
