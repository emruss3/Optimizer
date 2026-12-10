"""Render floor cutaways and room camera views from the audited GLB."""
import json
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

FT=.3048
out,width,samples,*options=sys.argv[sys.argv.index('--')+1:]
out=Path(out)
width=int(width);samples=int(samples)
spec=json.loads((out/'geometry.json').read_text())
detail=spec['interior']
mode=options[0] if options else 'floors'
assert mode in ('floors','detail'),mode
frames=(json.loads(Path(options[1]).read_text())['interior'] if len(options)>1 else detail)
jobs=([(i,label+'-interior',None) for i,label in enumerate(('main','upper'))] if mode=='floors' else
      [(i,'detail-'+v['name'],v) for i,f in enumerate(frames['floors']) for v in f['reviewViews']])
if not jobs:
    raise ValueError('Detail views require registered rooms and camera directions.')
view_manifest={}

for i,label,view in jobs:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(out/'model.glb'))
    scene=bpy.context.scene
    f=detail['floors'][i]; lev=spec['levels'][i]
    base=lev['baseFt']
    cap=bpy.data.materials.new('Cut plane');cap.diffuse_color=(.23,.22,.21,1)
    cap.use_nodes=True
    cap.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=cap.diffuse_color
    door_ids={'I-'+d['id'] for d in f['doors']}
    wall_ids={'I-'+n for n in f['walls']}
    covering_ids={'I-skirting-'+n for n in f['walls']}|{'I-flooring-'+n for n in f['rooms']}
    op_ids={o['id'] for o in spec['openings'] if o['story']==i}
    fixture_ids={'I-'+o['id'] for o in f['fixtures']}
    high_treads={'I-main-stair:'+t['id'] for t in detail['stairs']['treads'] if t['topFt']>=base-3.40}
    exterior=f'L{i}:wall:'
    for ob in tuple(scene.objects):
        n=ob.name; prefix=n.split(':',1)[0]
        remove=ob.type!='MESH'
        cut=(prefix in (wall_ids|door_ids|op_ids) or n.startswith(exterior))
        if not remove:
            keep=(cut or n==f'L{i}:slab' or prefix in fixture_ids|covering_ids
                  or (prefix=='I-main-stair' and (i==0 or n in high_treads)) or (prefix=='I-main-guard' and i==1)
                  or prefix in {'I-'+o['id'] for o in f['outdoors']} and ':deck' in n)
            remove=not keep
        if remove:
            bpy.data.objects.remove(ob,do_unlink=True)
        elif cut:
            # Cut the same wall geometry that was exchanged, not a re-drawn wall.
            # Keep both faces under the cut and cap new section edges.
            Z=(base+3.82)*FT
            world=ob.matrix_world.copy()
            bm=bmesh.new();bm.from_mesh(ob.data);bm.transform(world)
            cutres=bmesh.ops.bisect_plane(bm,geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                dist=1e-6,plane_co=(0,0,Z),plane_no=(0,0,1),clear_outer=True)
            boundary=[e for e in cutres['geom_cut'] if isinstance(e,bmesh.types.BMEdge) and e.is_valid and e.is_boundary]
            if boundary:
                ob.data.materials.append(cap)
                for face in bmesh.ops.holes_fill(bm,edges=boundary,sides=0)['faces']:
                    face.material_index=len(ob.data.materials)-1
            if not bm.faces:
                bm.free()
                bpy.data.objects.remove(ob,do_unlink=True)
                continue
            assert max(v.co.z for v in bm.verts)<Z+.0001, n
            bm.transform(world.inverted())
            bm.to_mesh(ob.data);bm.free()
    if wood:=bpy.data.materials.get('indoorOak'):
        # Keep the exchanged GLB finish portable. The studio can add a
        # procedural board network when it reopens the same model.
        tex=wood.node_tree;n=tex.nodes;links=tex.links
        g=n.new('ShaderNodeTexCoord');b=n.new('ShaderNodeTexBrick')
        b.inputs['Brick Width'].default_value=.82
        b.inputs['Row Height'].default_value=.103
        b.inputs['Mortar Size'].default_value=.0014
        b.inputs['Scale'].default_value=1
        b.inputs['Color1'].default_value=(.40,.24,.124,1)
        b.inputs['Color2'].default_value=(.55,.36,.21,1)
        b.inputs['Mortar'].default_value=(.28,.164,.080,1)
        links.new(g.outputs['Object'],b.inputs['Vector'])
        links.new(b.outputs['Color'],n.get('Principled BSDF').inputs['Base Color'])
    if tile:=bpy.data.materials.get('tile'):
        tex=tile.node_tree;n=tex.nodes;links=tex.links
        g=n.new('ShaderNodeTexCoord');b=n.new('ShaderNodeTexBrick')
        b.inputs['Brick Width'].default_value=.29
        b.inputs['Row Height'].default_value=.29
        b.inputs['Mortar Size'].default_value=.0016
        b.inputs['Scale'].default_value=1
        b.offset=0
        b.inputs['Color1'].default_value=(.68,.73,.70,1)
        b.inputs['Color2'].default_value=(.62,.69,.65,1)
        b.inputs['Mortar'].default_value=(.45,.50,.47,1)
        links.new(g.outputs['Object'],b.inputs['Vector'])
        links.new(b.outputs['Color'],n.get('Principled BSDF').inputs['Base Color'])
    frame_ring=f['rooms'][view['room']]['ring'] if view else lev['outlineFt']
    eye=tuple(view['eye']) if view else (.34,-.65,1.50)
    xs,ys=zip(*frame_ring);z=base*FT; span=max(max(xs)-min(xs),max(ys)-min(ys))*FT
    x=(min(xs)+max(xs))*FT/2; y=(min(ys)+max(ys))*FT/2
    target=Vector((x,y,z+.15))
    bgcolor=(.68,.66,.63)
    plane=bpy.data.materials.new('Warm neutral paper');plane.diffuse_color=(*bgcolor,1)
    plane.use_nodes=True
    plane.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*bgcolor,1)
    backdrop=(3.55 if i else spec['slabFt'])*FT
    bpy.ops.mesh.primitive_plane_add(size=span*6,location=(x,y,z-backdrop-.032))
    bpy.context.object.data.materials.append(plane)
    scene.world=bpy.data.worlds.new('Interior studio'); scene.world.use_nodes=True
    scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value=(.84,.87,.96,1)
    scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value=.34
    def light(x,y,z,power,size):
        bpy.ops.object.light_add(type='AREA',location=(x,y,z))
        a=bpy.context.object;a.data.energy=power;a.data.shape='DISK';a.data.size=size
        a.rotation_euler=(target-a.location).to_track_quat('-Z','Y').to_euler()
    light(x-span*.48,y-span*.38,z+span*.77,span**2*7,span*.65)
    light(x+span*.44,y+span*.35,z+span*.80,span**2*4,span*.79)
    bpy.ops.object.camera_add(location=(x+span*eye[0],y+span*eye[1],z+span*eye[2]))
    cam=bpy.context.object;cam.data.type='ORTHO'
    cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.camera=cam
    # Frame to the projected plan envelope, not a fixed distance per home.
    rot=cam.rotation_euler.to_matrix().inverted()
    # Include space for taller kitchen appliances and shower doors.
    markers=[rot@(Vector((a*FT,b*FT,z+c))-target) for a,b in frame_ring for c in (0,1.90 if view else 1.12)]
    a,A=min(v.x for v in markers),max(v.x for v in markers)
    b,B=min(v.y for v in markers),max(v.y for v in markers)
    cam.location+=rot.inverted()@Vector(((a+A)/2,(b+B)/2,0))
    w=max(A-a,(B-b)/1.4)*1.16
    h=(B-b)*1.15
    cam.data.ortho_scale=max(w,h)
    bpy.context.scene.render.resolution_x=width if w>=h else int(width*w/h)
    bpy.context.scene.render.resolution_y=width if h>=w else int(width*h/w)
    scene.render.resolution_percentage=100
    scene.render.engine='CYCLES';scene.cycles.samples=samples
    scene.cycles.use_denoising=False
    scene.cycles.adaptive_threshold=.045
    scene.cycles.max_bounces=5
    scene.view_settings.view_transform='AgX'
    scene.render.image_settings.file_format='JPEG'
    scene.render.image_settings.quality=95
    scene.render.filepath=str(out/(label+'.jpg'))
    bpy.ops.render.render(write_still=True)
    view_manifest[label]={'file':label+'.jpg','storey':i,'room':view['room'] if view else None,
        'orthographicMetres':round(cam.data.ortho_scale,6),'cameraLocationMetres':[round(x,6) for x in cam.location],
        'cameraRotationRadians':[round(x,6) for x in cam.rotation_euler]}
if mode=='detail':
    (out/'interior-detail-views.json').write_text(json.dumps(view_manifest,indent=2)+'\n')
