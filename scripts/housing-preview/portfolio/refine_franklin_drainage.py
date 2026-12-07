"""Model continuous roof drainage and PBR finish for Conar and Hardeman.

blender -b --python-exit-code 1 --python refine_franklin_drainage.py -- PLACEMENT_DIR [fr01|fr02]

The operating drainage paths stay on their own roof levels. Lower roofs and
detached garages receive independent outlets. No landing, opening, footprint
or driveway pin moves. Coordinates below are in the original model's feet.
"""
import math
import pathlib
import sys

import bpy
from mathutils import Vector

root, *chosen = sys.argv[sys.argv.index('--') + 1:]
root = pathlib.Path(root)
FT = .3048

def material(name, rgb, rough=.56, metal=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes['Principled BSDF']
    bs.inputs['Base Color'].default_value = (*rgb,1)
    bs.inputs['Roughness'].default_value = rough
    bs.inputs['Metallic'].default_value = metal
    return m

def mesh(name, vertices, faces, m):
    data = bpy.data.meshes.new(name)
    data.from_pydata([[a*FT for a in p] for p in vertices], [], faces)
    data.update()
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    data.materials.append(m)
    ob['franklin_drainage'] = True
    return ob

def box(name, p, q, m):
    x,y,z=p
    X,Y,Z=q
    return mesh(name, [(a,b,c) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]],
               [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)], m)

# Double-wall half-round profile. The interior and lips remain visible from high
# cameras. A run has one shared ring at each corner, not intersecting bars.
profile = [(-.155, .115), (-.154,.037), (-.119,-.058), (-.059,-.116),
           (0,-.131), (.059,-.116), (.119,-.058), (.154,.037), (.155,.115),
           (.132,.115), (.131,.041), (.100,-.045), (.048,-.096), (0,-.108),
           (-.048,-.096), (-.100,-.045), (-.131,.041), (-.132,.115)]

def gutter(name, points, metal):
    tangents=[]
    for a,b in zip(points,points[1:]):
        tangent=Vector((b[0]-a[0],b[1]-a[1]))
        tangent.normalize()
        tangents.append(Vector((-tangent.y,tangent.x)))
    normals=[tangents[0]]
    for a,b in zip(tangents,tangents[1:]):
        m=(a+b).normalized()
        normals.append(m/max(.45,m.dot(a)))
    normals.append(tangents[-1])
    vertices=[]
    for (x,y,z),normal in zip(points,normals):
        vertices.extend((x+d*normal.x,y+d*normal.y,z+h) for d,h in profile)
    n=len(profile)
    faces=[]
    for i in range(len(points)-1):
        faces.extend((i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for j in range(n))
    faces.extend([tuple(range(n-1,-1,-1)),tuple((len(points)-1)*n+j for j in range(n))])
    return mesh(name+' continuous mitered gutter',vertices,faces,metal)

def downspout(name, points, metal, strap, shoe_z=None):
    # Square leader elbows are one continuous solid with corner rings sharing
    # vertices. Sloping/vertical transitions are not just loose placed boxes.
    dirs=[(Vector(b)-Vector(a)).normalized() for a,b in zip(points,points[1:])]
    o=(Vector(points[2])-Vector(points[0]))
    h=Vector((o.x,o.y,0)).normalized()
    if h.length<.1: h=Vector((1,0,0))
    w=h.cross(Vector((0,0,1)))
    verts=[]
    for i,p in enumerate(points):
        d=dirs[0] if i==0 else dirs[-1] if i==len(points)-1 else (dirs[i-1]+dirs[i]).normalized()
        n=w.cross(d).normalized()
        c=Vector(p)
        verts.extend(tuple(c+a*w+b*n) for a,b in [(-.108,-.071),(.108,-.071),(.108,.071),(-.108,.071)])
    faces=[(3,2,1,0)]
    for i in range(len(points)-1):
        faces.extend((4*i+j,4*i+(j+1)%4,4*(i+1)+(j+1)%4,4*(i+1)+j) for j in range(4))
    faces.append(tuple(4*(len(points)-1)+j for j in range(4)))
    mesh(name+' connected collector and downspout',verts,faces,metal)
    a,b=points[-3],points[-2]
    if abs(a[0]-b[0])+abs(a[1]-b[1])<.025:
        for frac in (.18,.54,.85):
            z=a[2]+(b[2]-a[2])*frac
            box(name+' mounting band',(a[0]-.129,a[1]-.092,z-.035),(a[0]+.129,a[1]+.092,z+.035),strap)
    if shoe_z is not None:
        x,y=points[-1][:2]
        box(name+' splash shoe',(x-.17,y-.17,shoe_z),(x+.17,y+.17,shoe_z+.064),strap)

def install_roof_drainage(slug, metal, strap):
    if slug=='fr01':
        gutter('Conar west hip',[(17.51,-.72,21.85),(-.73,-.72,21.80),(-.73,39.70,21.74),(17.52,39.70,21.71)],metal)
        downspout('Conar west entry-side', [(-.73,.34,21.84),(-.73,.34,21.57),(-.17,.60,20.91),
            (-.17,.60,2.29),(-.17,.60,.52),(-.49,.60,.29)],metal,strap,.018)
        downspout('Conar west rear',[(16.93,39.70,21.74),(16.93,39.70,21.50),(16.70,39.18,20.91),
            (16.70,39.18,2.13),(16.70,39.18,.47),(16.70,39.49,.25)],metal,strap,.02)
        gutter('Conar upper east eave',[(46.59,2.39,23.56),(46.59,41.44,23.45)],metal)
        downspout('Conar upper east rear',[(46.59,40.91,23.48),(46.59,40.91,23.23),(46.21,40.72,22.66),
            (46.21,40.72,2.76),(46.21,40.72,.50),(46.49,40.72,.27)],metal,strap,.018)
        # Front gallery and right gallery are different shed elevations, so
        # each feeds its own column-mounted collector rather than a fake bend.
        gutter('Conar front porch wrap',[(24.24,-10.56,12.43),(52.62,-10.56,12.35),(52.62,-9.70,12.34)],metal)
        downspout('Conar front porch column',[(52.14,-10.54,12.38),(52.14,-10.54,12.09),(51.98,-9.27,11.33),
            (51.98,-9.27,3.05),(51.98,-9.27,.42),(52.27,-9.34,.27)],metal,strap,.018)
        gutter('Conar east porch return',[(52.62,-1.31,13.24),(52.62,7.60,13.18),(51.74,7.60,13.17)],metal)
        downspout('Conar east porch column',[(52.62,6.11,13.21),(52.62,6.11,12.88),(52.16,6.04,12.35),
            (52.16,6.04,2.92),(52.16,6.04,.47),(52.46,6.04,.26)],metal,strap,.018)
        garage=[(11.31,11.86,44.45,69.53,9.63),(46.68,46.13,44.45,69.53,9.63)]
    else:
        gutter('Hardeman primary hip return',[(9.60,-1.13,23.47),(-.72,-.72,23.48),(-.72,38.70,23.37),
            (31.72,38.70,23.34),(31.72,-1.99,23.46)],metal)
        for side,x,wall_x in [('west',-.72,-.16),('east',31.72,31.16)]:
            downspout('Hardeman '+side+' rear wall',[(x,38.16,23.43),(x,38.16,23.14),(wall_x,37.87,22.42),
                (wall_x,37.87,3.99),(wall_x,37.87,.53),(x*.6+wall_x*.4,38.09,.30)],metal,strap,.02)
        # Gutter follows the full front roof and returns briefly along both
        # fascia ends. Spouts then dog-leg behind the original corner posts.
        gutter('Hardeman full-width porch wrap',[(-.82,-6.91,13.82),(-.82,-8.01,13.68),
            (31.90,-8.01,13.61),(31.90,-6.88,13.77)],metal)
        for side,x,col in [('west',-.61,.04),('east',31.70,31.17)]:
            downspout('Hardeman porch '+side,[(x,-8.01,13.67),(x,-8.01,13.39),(col,-7.23,12.68),
                (col,-7.23,4.23),(col,-7.23,.57),(x,-7.01,.31)],metal,strap,.02)
        garage=[(-.72,-.13,47.45,72.57,9.86),(32.12,31.58,47.45,72.57,9.86)]
    for i,(x,wall_x,y,Y,z) in enumerate(garage):
        gutter(slug+' detached garage '+str(i+1),[(x,y,z),(x,Y,z-.06)],metal)
        downspout(slug+' detached garage '+str(i+1),[(x,Y-.48,z-.02),(x,Y-.48,z-.27),
            (wall_x,Y-.77,z-.91),(wall_x,Y-.77,1.44),(wall_x,Y-.77,.48),
            (x,Y-.77,.27)],metal,strap,.016)

def micro_noise(x,y,seed):
    return ((math.sin((x+seed)*127.1+(y-seed)*311.7)*43758.5453123)%1)*2-1

def split_tiles(u,v,pattern):
    pitches={'lap':(1,8), 'brick':(5,8), 'shingle':(8,7), 'oak':(1,4)}
    nx,ny=pitches[pattern]
    xp,yp=u*nx,v*ny
    row=math.floor(yp)
    col=math.floor(xp+(row%2)*.5)
    x=(xp+(row%2)*.5)%1
    y=yp%1
    variation=micro_noise(col%nx,row%ny,9)
    grain=micro_noise(u,v,5)*.41+math.sin(x*41+y*27)*.33+math.sin(u*183-v*19)*.26
    if pattern=='lap':
        seam=(1-smoothstep((y-.027)/.076)) * .7
        return .11*grain-.96*seam+.067*variation, .81*(1-y)-.68*seam+.021*grain
    if pattern=='oak':
        wave=math.sin(u*450+math.sin(v*17)*1.4+math.sin(u*49-v*6)*.75)
        return .38*wave+.11*variation+.09*grain, .15*wave+.08*grain
    seam=min(x,1-x)*2.1 if pattern=='brick' else min(x,1-x)*3.0
    seam=min(seam,y,1-y)
    grout=1-smoothstep((seam-.028)/.095)
    return .22*variation*(1-grout)+.16*grain, .70*(1-grout)+.046*grain,grout

def smoothstep(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)

def tiled_finish(name, pattern, rgb, rough):
    n=256
    m=material(name,rgb,rough)
    data=[]
    heights=[]
    for y in range(n):
        for x in range(n):
            tone,height,*grout=split_tiles(x/n,y/n,pattern)
            edge=grout[0] if grout else 0
            mortar=(.41,.377,.34) if pattern=='brick' else (.026,.031,.035)
            for c,g in zip(rgb,mortar):
                data.append(min(1,max(.001,c*(1+.19*tone)*(1-edge)+g*edge)))
            data.append(1)
            heights.append(height)
    normals=[]
    strength={'lap':1.28,'oak':.36,'brick':1.64,'shingle':1.1}[pattern]
    for y in range(n):
        for x in range(n):
            sx=(heights[y*n+(x+1)%n]-heights[y*n+(x-1)%n])*strength
            sy=(heights[((y+1)%n)*n+x]-heights[((y-1)%n)*n+x])*strength
            normal=Vector((-sx,-sy,1)).normalized()
            normals += [c*.5+.5 for c in normal]+[1]
    nodes=m.node_tree.nodes
    links=m.node_tree.links
    bs=nodes.get('Principled BSDF')
    for kind, source in [('pigment',data), ('relief',normals)]:
        im=bpy.data.images.new(name+' '+kind,width=n,height=n,alpha=False)
        if kind=='relief': im.colorspace_settings.name='Non-Color'
        im.pixels.foreach_set(source)
        im.update()
        im.pack()
        image=nodes.new('ShaderNodeTexImage')
        image.image=im
        if kind=='pigment':
            links.new(image.outputs['Color'],bs.inputs['Base Color'])
        else:
            normal=nodes.new('ShaderNodeNormalMap')
            normal.inputs['Strength'].default_value=.83
            links.new(image.outputs['Color'],normal.inputs['Color'])
            links.new(normal.outputs['Normal'],bs.inputs['Normal'])
    return m

def replace_slot(obj, index, mat, finish):
    obj.data.materials[index]=mat
    uv=obj.data.uv_layers.active or obj.data.uv_layers.new(name='UVMap')
    to_world=obj.matrix_world
    to_normal=to_world.to_3x3().inverted().transposed()
    for poly in obj.data.polygons:
        if poly.material_index!=index: continue
        n=(to_normal @ poly.normal).normalized()
        for i in poly.loop_indices:
            x,y,z = to_world @ obj.data.vertices[obj.data.loops[i].vertex_index].co / FT
            a = x if abs(n.y)>=abs(n.x) else y
            if finish=='shingle' or abs(n.z)>.55:
                a,b=x,y+.4*z
            else:
                b=z
            w,h={'lap':(5.7,4.36),'brick':(3.3,2.02),'shingle':(5.25,2.95),'oak':(1.32,6.8)}[finish]
            uv.data[i].uv=(a/w,b/h)

def install_finishes(slug):
    conar=slug=='fr01'
    design='Conar' if conar else 'Hardeman'
    ops={
        'lap':tiled_finish(design+' hand-painted lap siding PBR', 'lap',
                          (.649,.651,.617) if conar else (.60,.616,.625),.72),
        'brick':tiled_finish(design+' pressed clay foundation PBR', 'brick',
                           (.365,.235,.184) if conar else (.326,.244,.198),.83),
        'shingle':tiled_finish(design+' weathered charcoal asphalt PBR', 'shingle',(.055,.058,.060),.88),
        'oak':tiled_finish(design+' white oak grain PBR', 'oak',(.258,.154,.089),.61),
    }
    glazed=material(design+' restrained reflective window glass',(.055,.088,.102),.19,.16)
    bs=glazed.node_tree.nodes['Principled BSDF']
    bs.inputs['IOR'].default_value=1.48
    bs.inputs['Coat Weight'].default_value=.24
    bs.inputs['Coat Roughness'].default_value=.10
    for o in list(bpy.context.scene.objects):
        if o.type!='MESH' or o.get('franklin_drainage'):continue
        for i,m in enumerate(list(o.data.materials)):
            s=m.name.lower()
            if s=='cream' or s.startswith('garage light lap siding'):
                replace_slot(o,i,ops['lap'],'lap')
            elif (s=='pier' or 'continuous raised foundation' in s or
                    ('bonded gallery plinth' in o.name.lower()) or
                    'solid-profile porch stair' in o.name.lower() or 'projecting brick stair cap' in s):
                replace_slot(o,i,ops['brick'],'brick')
            elif s=='roof' or s.startswith(('garage dark roof','conar accessory charcoal shingle')):
                replace_slot(o,i,ops['shingle'],'shingle')
            elif 'quarter-sawn white oak' in s:
                replace_slot(o,i,ops['oak'],'oak')
            elif s in ('glass','conar clear shaded glazing','glass(242, 248, 250)'):
                o.data.materials[i]=glazed

def batch_drainage():
    groups={}
    for o in bpy.context.scene.objects:
        if o.type=='MESH' and o.get('franklin_drainage'):
            prefix=('Coordinated gutter channels' if 'mitered gutter' in o.name else
                    'Connected rain leaders' if 'collector and downspout' in o.name else
                    'Mounted drainage details')
            groups.setdefault(prefix,[]).append(o)
    for prefix,items in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in items: o.select_set(True)
        bpy.context.view_layer.objects.active=items[0]
        bpy.ops.object.join()
        bpy.context.object.name=prefix

for slug in ('fr01','fr02'):
    if chosen and slug not in chosen: continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/(slug+'-v3.glb')))
    def points():
        return [o.matrix_world @ v.co / FT for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
    def bounds(pts):
        return [[round(f(p[i] for p in pts),4) for i in range(3)] for f in (min,max)]
    before=bounds(points())
    for o in list(bpy.context.scene.objects):
        if o.name.startswith(('Conar west gallery gutter bottom','Hardeman full-width front gutter bottom','Garage gutter and eave')):
            bpy.data.objects.remove(o,do_unlink=True)
    # Dark bronze on the documented Conar/Hardeman exterior, with a slightly
    # lighter finish at the collector shoes instead of gray floating strips.
    metal=material('Baked charcoal bronze rainware',(.055,.056,.052),.43,.37)
    strap=material('Bronze rain leader fasteners and shoes',(.077,.072,.060),.56,.29)
    install_roof_drainage(slug,metal,strap)
    install_finishes(slug)
    batch_drainage()
    bpy.context.view_layer.update()
    after=bounds(points())
    print(slug,'bounds in feet before',before,'after',after,flush=True)
    envelope=((-0.9,-11.9,-.12),(52.8,69.7,35.7)) if slug=='fr01' else ((-1,-12.25,-.12),(32.3,72.75,33.4))
    assert all(after[0][i]>=envelope[0][i]-.03 and after[1][i]<=envelope[1][i]+.003 for i in range(3)), after
    bpy.ops.export_scene.gltf(filepath=str(root/(slug+'-v4.glb')),export_format='GLB',export_texcoords=True,export_normals=True)
