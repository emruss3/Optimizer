"""Generate individual street glazing and an entry leaf from a reviewed schedule.

blender -b --python-exit-code 1 --python build_street_joinery.py -- PROFILE SOURCE.glb OUTPUT.glb
Bounds are in model feet. This stage uses existing apertures and never cuts a wall.
"""
from hashlib import sha256
from pathlib import Path
import json
import sys

FT=.3048
PANE='Scheduled window pane '
SIDE='Entry sidelight '
LEAF='Entry solid oak planks'


def pane_bounds(row):
    x,X,y,z,Z=row['boundsFt']
    columns, breaks=row['columns'],row['rowBreaks']
    if not (type(columns) is int and 1<=columns<=12 and x<X and z<Z and
            breaks[0]==0 and breaks[-1]==1 and all(a<b for a,b in zip(breaks,breaks[1:]))):
        raise ValueError(f"Invalid grid in {row['id']}")
    sections=row.get('sashColumns',[columns])
    if not sections or any(type(v) is not int or v<=0 for v in sections) or sum(sections)!=columns:
        raise ValueError(f"Invalid sash columns in {row['id']}")
    divisions={sum(sections[:i]) for i in range(1,len(sections))}
    pitch=(X-x)/columns
    for i in range(columns):
        a,b=x+i*pitch,x+(i+1)*pitch
        for j,(l,r) in enumerate(zip(breaks,breaks[1:])):
            s,t=z+(Z-z)*l,z+(Z-z)*r
            a1,b1=a+(.086 if i in divisions else .042 if i else 0),b-(.086 if i+1 in divisions else .042 if i+1<columns else 0)
            s1,t1=s+(.047 if j else 0),t-(.047 if j+2<len(breaks) else 0)
            if a1>=b1 or s1>=t1:raise ValueError(f"Pinched pane in {row['id']}")
            yield (f"{PANE}{row['id']} {i+1}-{j+1}", (a1,b1,y+.036,s1,t1))


def plan_check(profile, plan):
    for row in [*profile['windows'],profile['entry']]:
        x,X,y,*_=row['boundsFt']
        level=row['level']
        kind='entry' if row is profile['entry'] else 'window'
        assert any(o['kind']==kind and not o.get('rear') and not o.get('axis')
                   and all(abs(a-b)<.0001 for a,b in zip((x,X,y),(o['x1'],o['x2'],o['y'])))
                   for o in plan['floors'][level]['openings']), ('opening changed from plan',row['id'])


def generate(profile, source, output):
    import bmesh
    import bpy

    sha=lambda p:sha256(p.read_bytes()).hexdigest()
    old_sha=sha(source)
    if old_sha!=profile['sourceSha256']:raise ValueError('Schedule and legacy GLB do not match')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    glass=bpy.data.objects[profile['glassMesh']]
    frame=bpy.data.objects[profile['frameMesh']]
    glass_mat=glass.data.materials[0]
    iron=bpy.data.materials[profile['frameMaterial']]

    def remove(obj,preds):
        m=bmesh.new(); m.from_mesh(obj.data)
        vs={v:tuple(obj.matrix_world@v.co/FT) for v in m.verts}
        faces=[f for f in m.faces if any(all(check(*vs[v]) for v in f.verts) for check in preds)]
        if not faces:raise ValueError(f'Nothing selected in {obj.name}')
        bmesh.ops.delete(m,geom=faces,context='FACES')
        m.to_mesh(obj.data);m.free();obj.data.update()
        return len(faces)

    def glazing(x,X,y,z,Z):
        return lambda a,b,c:x-.004<=a<=X+.004 and y+.028<=b<=y+.093 and z-.004<=c<=Z+.004

    def internal_members(x,X,y,z,Z):
        # Horizontal rails span the width; vertical bars overlap the head and
        # sill. Match them independently without removing the perimeter frame.
        return [
            lambda a,b,c:x-.078<=a<=X+.078 and y-.085<=b<=y+.060 and z+.11<c<Z-.11,
            lambda a,b,c:x+.11<a<X-.11 and y-.085<=b<=y+.060 and z-.075<=c<=Z+.075,
        ]

    assemblies=[*profile['windows'],profile['entry']]
    ids={r['id'] for r in assemblies}
    if len(ids)!=len(assemblies):raise ValueError('Duplicate opening ID')
    panels=profile.get('blankPanels',[])
    panel_bounds=[row['legacyBoundsFt'] for row in panels]
    def old_band_frame(x,X,y,z,Z):
        return lambda a,b,c:x-.085<=a<=X+.085 and y-.088<=b<=y+.061 and z-.109<=c<=Z+.109
    glass_faces=remove(glass,[glazing(*r['boundsFt']) for r in assemblies]+[glazing(*v) for v in panel_bounds])
    frame_faces=remove(frame,[f for r in assemblies for f in internal_members(*r['boundsFt'])]
                       +[old_band_frame(*r) for r in panel_bounds])

    def box(batch,x,X,y,Y,z,Z):
        verts,faces=batch; i=len(verts)
        verts.extend([(a*FT,b*FT,c*FT) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))])
        faces.extend(tuple(i+j for j in f) for f in ((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)))

    def mesh(name,batch,mat):
        verts,faces=batch
        d=bpy.data.meshes.new(name);d.from_pydata(verts,[],faces);d.update()
        if name.startswith('Restored masonry '):
            tex=d.uv_layers.new()
            for loop in d.loops:
                x,y,z=verts[loop.vertex_index]
                tex.data[loop.index].uv=(x/1.6,z/1.25)
        o=bpy.data.objects.new(name,d);bpy.context.collection.objects.link(o);o.data.materials.append(mat)

    for row in panels:
        a,b,y,z,Z=row['legacyBoundsFt'];batch=([],[])
        box(batch,a-.095,b+.095,row['faceY'],y+.25,z-.09,Z+.09)
        mesh('Restored masonry '+row['id'],batch,bpy.data.materials['Harpeth ivory painted brick with shallow mineral relief'])
        # Restore a lintel immediately over the lower, plan-backed window.
        for o in tuple(bpy.context.scene.objects):
            if not o.name.startswith(row['trimPrefix']):continue
            suffix=o.name[len(row['trimPrefix']):]
            inv=o.matrix_world.inverted()
            for v in o.data.vertices:
                point=o.matrix_world@v.co
                if suffix.startswith('lintel'):
                    point.z-=(26.04-row['trimHeadZ'])*FT
                elif suffix.startswith(('inner rebate','deep limestone jamb')) and point.z>row['trimHeadZ']*FT:
                    point.z=row['trimHeadZ']*FT
                v.co=inv@point
            o.data.update()

    probes={}
    for row in profile['windows']:
        name=row['id']
        bars=([],[])
        for pane,(a,b,c,d,e) in pane_bounds(row):
            g=([],[]);box(g,a,b,c,c+.048,d,e);mesh(pane,g,glass_mat)
            probes[pane]=[(a+b)/2,c,(d+e)/2]
        x,X,y,z,Z=row['boundsFt']
        sections=row.get('sashColumns',[row['columns']])
        divisions={sum(sections[:i]) for i in range(1,len(sections))}
        for i in range(1,row['columns']):
            k=x+(X-x)*i/row['columns']
            w=.096 if i in divisions else .047
            if i in divisions:
                stile=([],[])
                box(stile,k-w,k+w,y-.080,y+.104,z,Z)
                mesh(f'Scheduled sash divider {name} {i}',stile,iron)
            else:
                box(bars,k-w,k+w,y-.046,y+.092,z,Z)
        for frac in row['rowBreaks'][1:-1]:
            c=z+(Z-z)*frac
            box(bars,x,X,y-.048,y+.094,c-.055,c+.055)
        mesh('Scheduled iron grid '+name,bars,iron)

    x,X,y,z,Z=profile['entry']['boundsFt']
    # The illustration shows a solid vertical-plank door and a narrow strip
    # of glazing. Preserve the original rough width and centered circulation.
    w=(X-x)*.15
    oak=bpy.data.materials.new('Harpeth gray-stained oak entry')
    oak.use_nodes=True
    node=oak.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value=(.235,.251,.249,1)
    node.inputs['Roughness'].default_value=.63
    rails=([],[])
    a,b=x+w,X-w
    for i in range(13):
        u=a+(b-a)*i/13;v=a+(b-a)*(i+1)/13
        box(rails,u+.012,v-.012,y-.04,y+.066,z,Z)
    box(rails,a,b,y+.061,y+.11,z,Z)
    mesh(LEAF,rails,oak)
    for name,a,b in [('west',x,x+w),('east',X-w,X)]:
        g=([],[]);box(g,a+.085,b-.085,y+.052,y+.094,z+.06,Z-.06);mesh(SIDE+name,g,glass_mat)
        probes[SIDE+name]=[(a+b)/2,y+.052,(z+Z)/2]
    bars=([],[])
    for k in (x+w,X-w):
        box(bars,k-.091,k+.091,y-.075,y+.111,z,Z)
    mesh('Entry sidelight stiles',bars,iron)
    lever=([],[])
    box(lever,(x+X)/2+.48,(x+X)/2+.68,y-.20,y-.04,z+3.1,z+3.17)
    mesh('Entry iron pull',lever,iron)
    bpy.ops.export_scene.gltf(filepath=str(output),export_format='GLB',export_normals=True,export_texcoords=True,export_extras=True)
    result={'glassFacesReplaced':glass_faces,'frameFacesReplaced':frame_faces,
            'sourceSha256':old_sha,'meshSha256':sha(output),'paneProbes':probes,
            'blankPanels':panels,'windowSchedule':profile['windows'],'entrySchedule':profile['entry'],'exceptions':profile['exceptions']}
    output.with_suffix('.joinery.json').write_text(json.dumps(result,indent=2)+'\n')


if __name__=='__main__':
    profile,source,output=map(Path,sys.argv[sys.argv.index('--')+1:])
    generate(json.loads(profile.read_text()),source,output)
