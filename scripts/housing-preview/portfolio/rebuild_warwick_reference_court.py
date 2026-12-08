"""Rebuild Warwick V5 around the inward-facing forecourt garage in the reference.

Run from repo root: blender -b --python-exit-code 1 --python scripts/housing-preview/portfolio/rebuild_warwick_reference_court.py
Feet, positive y away from street. This is a revised concept model, not the reference plans.
"""
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector

FT=.3048
root=Path('public/home-designs/middle-tennessee/placement')
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'gh01-v4.glb'))
limestone=bpy.data.materials['Regional ashlar • varied courses and relief']
glass=bpy.data.materials['Glazing • varied sky/interior return']
roof=bpy.data.materials['roof']
bronze=bpy.data.materials['darkbronze']
concrete=bpy.data.materials['Garage and landing honed concrete']
door=bpy.data.materials['Court door painted bronze']
trim=bpy.data.materials['Tudor unpolished pale limestone']
gutter=bpy.data.materials['Folded rainwater metal • Graphite']

def xy_east(x,y):
    return (x+17.4, -16.2+(y+9.6)*54.2/41.1)

# Keep left gable roof, plinth, glazing and rear porch. Move the intact dormer
# and east gable, discarding the added far-right appendage and former roof link.
for ob in list(bpy.context.scene.objects):
    if ob.type!='MESH':
        continue
    name=ob.name
    if any(key in name for key in ('Continuous open roof gutters','Coupled elbow downspouts','Gutter drop outlets',
            'Infilled former inward','Mudroom pedestrian','Garage cross-gable','Court masonry pier',
            'Overhead masonry header','Recessed sectional','Dark fascia and gutter','Garage paved threshold',
            'Top panel divided glazing','Attached vehicle slab','Outward','Garage east wall','Garage west rear',
            'Garage clerestory','Garage back wall','garage projecting','garage deep','Garage side stone',
            'Buff continuous stone head','Buff stone jamb','Inset panel rail','Joining garage brick gable','Outer garage brick gable')):
        bpy.data.objects.remove(ob,do_unlink=True)
        continue
    bm=bmesh.new()
    bm.from_mesh(ob.data)
    mx=ob.matrix_world; inv=mx.inverted()
    coords={v:mx@v.co/FT for v in bm.verts}
    def keep(f):
        xs=[coords[v].x for v in f.verts]
        if max(xs) <= 28.86:
            return True
        if min(xs)<36.44 or max(xs)>64.46:
            return False
        # Dark hood/trim batch also contained obsolete front garage additions.
        # Those are outside this side of the old mass and excluded above.
        return True
    for f in list(bm.faces):
        if not keep(f): bm.faces.remove(f)
    for v in list(bm.verts):
        if not v.link_faces:
            bm.verts.remove(v)
        elif coords[v].x>36.44:
            p=coords[v]
            p.x,p.y=xy_east(p.x,p.y)
            v.co=inv@(p*FT)
    if not bm.faces:
        bpy.data.objects.remove(ob,do_unlink=True)
    else:
        bm.to_mesh(ob.data)
        ob.data.update()
    bm.free()

def mesh(name,xyz,faces,mat):
    data=bpy.data.meshes.new(name)
    data.from_pydata([[v*FT for v in c] for c in xyz],[],faces)
    data.update()
    ob=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(ob)
    if mat:
        data.materials.append(mat)
        uv=data.uv_layers.new()
        for f in data.polygons:
            axis=max(range(3),key=lambda i:abs(f.normal[i]))
            a,b=(i for i in range(3) if i!=axis)
            for i in f.loop_indices:
                x,y=xyz[data.loops[i].vertex_index][a],xyz[data.loops[i].vertex_index][b]
                uv.data[i].uv=(x/4.7,y/3.2)
    return ob

FACES=((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))

def box(name,x,y,z,X,Y,Z,mat=None):
    return mesh(name,[(a,b,c) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],FACES,mat)

# The widened hyphen is behind the turning area rather than across it. The
# reference-inspired garage sits inside the right mass and has no street-eave door.
ex=54.6
box('Court approach garage floor slab',ex,-9.15,-.13,80.6,11.3,.19,concrete)
box('Continued limestone east gable courtyard cheek',ex-.30,-16.2,.60,ex+.30,-8.6,14.45,limestone)
box('Continued limestone east gable courtyard heel',ex-.30,9.4,.60,ex+.30,11.32,14.45,limestone)
box('Court-side structural head continuous masonry',ex-.30,-8.6,8.65,ex+.30,9.4,14.45,limestone)
# Remove every displaced V4 wall that would obstruct the inward door.
bounds_cut=([ex-1.35,-8.6,.20],[ex+1.35,9.4,8.65])
for ob in list(bpy.context.scene.objects):
    if ob.type!='MESH' or ob.name.startswith(('Court','Continued')):
        continue
    mx=ob.matrix_world; inv=mx.inverted()
    world=[mx@Vector(v)/FT for v in ob.bound_box]
    lo=[min(v[i] for v in world) for i in range(3)]; hi=[max(v[i] for v in world) for i in range(3)]
    if any(hi[i] < bounds_cut[0][i] or lo[i] > bounds_cut[1][i] for i in range(3)):
        continue
    bm=bmesh.new()
    bm.from_mesh(ob.data)
    for a in bounds_cut:
        for i,x in enumerate(a):
            q=Vector((0,0,0)); q[i]=x*FT
            n=Vector((0,0,0)); n[i]=1
            bmesh.ops.bisect_plane(bm, geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                dist=.00008,plane_co=inv@q,plane_no=(mx.to_3x3().transposed()@n).normalized())
    for f in list(bm.faces):
        ce=mx@f.calc_center_median()/FT
        if all(bounds_cut[0][i]-.001<=ce[i]<=bounds_cut[1][i]+.001 for i in range(3)):
            bm.faces.remove(f)
    for v in list(bm.verts):
        if not v.link_faces: bm.verts.remove(v)
    bm.to_mesh(ob.data)
    ob.data.update()
    bm.free()

for a,b in ((-8.76,-8.60),(9.4,9.56)):
    box('Court-facing honed jamb',ex-.48,a,.22,ex+.32,b,8.66,trim)
box('Court-facing ashlar lintel',ex-.49,-8.77,8.65,ex+.29,9.57,8.98,trim)
box('Inward continuous sectional backing',ex+.27,-8.58,.24,ex+.40,9.38,8.60,bronze)
for row in range(4):
    z=.24+row*2.09
    box('Inward-facing sectional panel',ex+.12,-8.58,z,ex+.36,9.38,z+2.025,door)
    for j in range(4):
        a=-8.2+j*4.45
        box('Inward sectional raised field',ex+.045,a,z+.26,ex+.16,a+3.75,z+1.77,door)
for y in (-8.56,9.37):
    box('Inward sectional trim',ex+.015,y,.235,ex+.21,y+.045,8.60,bronze)
box('Inward bay concrete threshold',ex-.10,-8.68,-.07,ex+.42,9.47,.23,concrete)

# Existing right gable remains a single roof silhouette. The former garage
# wing is gone. Recenter the lower connector and roof as the reference reads.
box('Connection plinth',28,11.3,0,54.6,42.7,.60,limestone)
for a,b in ((28,37.0),(42.4,54.6)):
    box('Court-side hyphen ashlar front',a,11.28,.6,b,11.91,14.30,limestone)
for z,Z in ((.6,3.03),(9.52,14.30)):
    box('Court-side hyphen opening height',37.0,11.28,z,42.4,11.91,Z,limestone)
box('Court-side link glaze',37.10,11.66,3.06,42.30,11.81,9.46,glass)
for x in (37.0,38.72,40.52,42.25):
    box('Court-side link narrow frame',x,11.57,3.04,x+.12,11.82,9.49,bronze)
box('Court-side hyphen garden wall',28,42.17,.60,54.6,42.7,14.30,limestone)
box('Right rear utility end enclosing court link',54.16,38.0,.6,54.71,42.7,14.30,limestone)
mesh('Link low standing ridged roof',
     [(27.7,11.04,14.28),(54.69,11.04,14.28),(54.69,26.82,18.02),(27.7,26.82,18.02),
      (27.7,26.82,18.02),(54.69,26.82,18.02),(54.69,42.99,14.28),(27.7,42.99,14.28)],
     [(0,1,2,3),(4,5,6,7)],roof)
box('Link court gutter',28.14,10.96,14.13,54.42,11.22,14.37,gutter)
box('Link courtyard downspout',28.22,11.08,.29,28.42,11.34,14.17,gutter)
box('Link rear gutter',28.14,42.64,14.13,54.42,42.96,14.37,gutter)
box('Link rear downspout',54.26,42.55,.26,54.46,42.82,14.17,gutter)
for k,(x,y,Y) in enumerate(((-.60,-.60,47.64),(28.64,-.59,47.65))):
    box(f'West gable low eave gutter {k}',x-.10,y,18.86,x+.14,Y,19.06,gutter)
    box(f'West gable downspout {k}',x+.02*(1-2*k),Y-1.34,.24,x+.18-.03*k,Y-1.15,18.93,gutter)
for k,(y,a,b) in enumerate(((-16.88,54.08,80.96),(38.67,54.14,80.99))):
    box(f'East gable low eave gutter {k}',a,y-.05,14.41,b,y+.18,14.64,gutter)
    end= -16.19 if k==0 else 38.04
    v=[(b-.37,y+.04,14.43),(b-.36,y+.04,14.06),(b-.36,end,13.62),(b-.36,end,.24)]
    for i,((x,a,z),(X,b,Z)) in enumerate(zip(v,v[1:])):
        box(f'East gable connected downspout {k}-{i}',min(x,X)-.087,min(a,b)-.092,min(z,Z)-.06,max(x,X)+.087,max(a,b)+.092,max(z,Z)+.06,gutter)

bpy.context.view_layer.update()
# This catches a buried door on the conceptual court even if the elevation looks tidy.
for y in (-7.6,.4,8.4):
    hit,p,_,_,o,_=bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(),Vector((50,y,4.5))*FT,Vector((1,0,0)))
    assert hit and abs(p.x/FT-ex)<.5 and o.name.startswith('Inward'),(y,p,o.name if o else None)
bounds=[o.matrix_world@v.co/FT for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
print('FINAL BOUNDS',[(round(min(p[i]for p in bounds),3),round(max(p[i]for p in bounds),3)) for i in range(3)])
bpy.ops.export_scene.gltf(filepath=str(root/'gh01-v5.glb'),export_format='GLB',export_extras=True)
