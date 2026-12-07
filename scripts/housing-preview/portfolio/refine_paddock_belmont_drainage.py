"""Retain authored footprints and upgrade the actual foundation and drainage meshes.

blender -b -t 2 --python-exit-code 1 --python refine_paddock_belmont_drainage.py -- PLACEMENT_DIR ga01 gh02
Model coordinates are feet. These are visible residential concept details, not drainage calculations.
"""
from pathlib import Path
import math
import random
import sys

import bpy
from mathutils import Vector
import bmesh

FT=.3048
ROOT,*SLUGS=sys.argv[sys.argv.index('--')+1:]
ROOT=Path(ROOT)


def material(name,color,rough=.7,metal=0):
    mat=bpy.data.materials.new(name);mat.use_nodes=True
    p=mat.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    return mat


def point(*p):
    return Vector(p)*FT


def mesh(name,vertices,faces,mat):
    data=bpy.data.meshes.new(name)
    data.from_pydata([point(*v) for v in vertices],[],faces)
    data.update()
    bm=bmesh.new()
    bm.from_mesh(data)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    bm.to_mesh(data)
    bm.free()
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(mat)
    uv=data.uv_layers.new(name='Local baked finish')
    for face in data.polygons:
        axis=max(range(3), key=lambda i:abs(face.normal[i]))
        for j in face.loop_indices:
            x,y,z=data.vertices[data.loops[j].vertex_index].co/FT
            uv.data[j].uv=((y*.58,z*.57) if axis==0 else (x*.58,z*.57) if axis==1 else (x*.58,y*.57))
    return obj


def box(name,p,mat):
    x,y,z,X,Y,Z=p
    v=[(i,j,k) for k in (z,Z) for i,j in ((x,y),(X,y),(X,Y),(x,Y))]
    return mesh(name,v,((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)),mat)


def direction(a,b):
    return (Vector(b[:2])-Vector(a[:2])).normalized()


def sectioned(name,points,profile,mat,normals=None,closed=False,orientation=1.0):
    """Sweep a connected profile; corner sections are mitered rather than stacked."""
    vertices=[]; faces=[]; quantity=len(points); width=len(profile)
    for i,(x,y,z) in enumerate(points):
        if normals is None:
            before=direction(points[i-1],points[i]) if i or closed else direction(points[0],points[1])
            after=direction(points[i],points[(i+1)%quantity]) if i+1<quantity or closed else before
            a=Vector((before.y,-before.x)); b=Vector((after.y,-after.x))
            normal=(a+b).normalized()
            normal*=orientation/normal.dot(a)
        else:
            normal=Vector(normals[i])
        for offset,drop in profile:
            vertices.append((x+normal.x*offset,y+normal.y*offset,z+drop))
    for i in range(quantity if closed else quantity-1):
        a=i*width; b=((i+1)%quantity)*width
        for k in range(width):
            j=(k+1)%width
            faces.append((a+k,a+j,b+j,b+k))
    if not closed:
        faces.extend((tuple(range(width-1,-1,-1)),tuple((quantity-1)*width+i for i in range(width))))
    return mesh(name,vertices,faces,mat)


def gutter(name,path,mat,closed=False):
    # Shaped 5-inch metal channel with open trough, rolled face and drip return.
    profile=((-0.04,0),(.015,0),(.015,-.19),(.055,-.27),(.27,-.27),(.32,-.21),
             (.32,-.03),(.36,-.034),(.36,-.23),(.30,-.31),(.047,-.31),(-.04,-.21))
    sectioned(name,path,profile,mat,closed=closed,orientation=-1.0)


def spout(name,path,mat,r=.105):
    """One welded mesh with bends, not a series of disconnected fittings."""
    vs=[]; faces=[]; N=8
    for i,p in enumerate(path):
        axis=(Vector(path[min(i+1,len(path)-1)])-Vector(path[max(0,i-1)])).normalized()
        x=axis.cross(Vector((0,1,0)))
        if x.length<.1:x=axis.cross(Vector((1,0,0)))
        x.normalize(); y=axis.cross(x).normalized()
        for k in range(N):
            th=2*math.pi*(k+.5)/N
            vs.append(Vector(p)+r*(math.cos(th)*x+math.sin(th)*y))
    for i in range(len(path)-1):
        for k in range(N):
            j=(k+1)%N; a=i*N
            faces.append((a+k,a+j,a+j+N,a+k+N))
    faces.extend((tuple(range(N-1,-1,-1)),tuple(range(len(vs)-N,len(vs)))))
    return mesh(name,vs,faces,mat)


def ray(origin,direction,maxdist=12.):
    sc=bpy.context.scene
    hit,p,_,_,ob,_=sc.ray_cast(bpy.context.evaluated_depsgraph_get(),point(*origin),Vector(direction),distance=maxdist*FT)
    return (ob,p/FT) if hit else (None,None)


def finish_grain(mat,seed,amplitude):
    """Small baked optical finish so glTF consumers see the same restrained grain."""
    mat.use_nodes=True
    n=mat.node_tree.nodes; links=mat.node_tree.links; p=n.get('Principled BSDF')
    # Preserve existing acquisition textures on the authored materials.
    if p.inputs['Base Color'].is_linked:
        return
    rgb=tuple(p.inputs['Base Color'].default_value[:3])
    rng=random.Random(seed); size=96
    albedo=bpy.data.images.new(mat.name+' baked mineral grain',size,size,alpha=True)
    albedo.colorspace_settings.name='Linear Rec.709'
    pixels=[]
    for i in range(size*size):
        x,y=i%size,i//size
        n1=.50*math.sin(2*math.pi*x/size*5)*math.cos(2*math.pi*y/size*4)+rng.uniform(-.5,.5)
        f=1+amplitude*n1
        pixels.extend((*[max(0,min(1,c*f)) for c in rgb],1))
    albedo.pixels.foreach_set(pixels)
    albedo.pack()
    im=n.new('ShaderNodeTexImage'); im.image=albedo
    links.new(im.outputs['Color'],p.inputs['Base Color'])


def paddock():
    mortar=material('Paddock continuous warm foundation mortar',(.39,.335,.255),.90)
    cap=material('Paddock honed limestone water-table cap',(.56,.485,.363),.78)
    stones=[material('Paddock laid limestone stem '+str(i),tuple(v*f for v in (.56,.466,.337)),.88)
            for i,f in enumerate((.78,.9,.98,1.07))]
    # Existing brick is suspended at z=1.36 ft. Solid backing overlaps it
    # by 0.13 ft and only extends below grade as far as the existing garage.
    box('Paddock foundation continuous masonry backing',(-.055,-.06,-.09,28.29,38.12,1.49),mortar)
    for bounds in ((-.19,.03,1.28,.04,37.97,1.49),(28.25,.03,1.28,28.49,37.97,1.49),
                   (-.035,37.99,1.28,28.33,38.34,1.49)):
        box('Paddock drip cap mortared to stem',bounds,cap)
    rng=random.Random(61221)
    # Three staggered courses. Stones are actual solids with recessed joints.
    # Do not overlay the original front porch and its raised entry approach.
    for row,(z,Z) in enumerate(((-.028,.404),(.442,.843),(.881,1.31))):
        for side,run in (('west',38.1),('east',38.1),('garden',28.32)):
            s=-.075
            while s<run:
                length=rng.choice((.76,1.12,1.33,1.52))
                if s<0: length=1.3-.27*row+rng.uniform(-.05,.05)
                t=min(run,s+length)
                stone=rng.choice(stones)
                # Sink every face into the backing, with a shallow natural relief.
                d=rng.uniform(.017,.057)
                if side=='east': p=(28.25,s,z,28.415+d,t,Z)
                elif side=='west': p=(-.18-d,s,z,-.035,t,Z)
                else: p=(s,38.06,z,t,38.29+d,Z)
                box('Paddock laid limestone stem coursing',p,stone)
                s=t+.039
    for m in [cap,*stones]:finish_grain(m,451,.11)

    gutter_m=material('Paddock bronze powder-coated drainage channel',(.118,.088,.056),.42,.47)
    # True hip eaves, excluding the projecting gable face. The cut-in side
    # returns have separate wash collectors and a joined lower conductor.
    gutter('Paddock main hip eave mitered gutter',[(11.24,-.72,19.86),(-.72,-.72,19.86),
        (-.72,38.72,19.81),(28.92,38.72,19.77),(28.92,18.7,19.82)],gutter_m)
    gutter('Paddock projecting gable east eave gutter',[(28.91,18.71,20.48),(28.91,-1.59,20.51)],gutter_m)
    gutter('Paddock projecting gable west eave gutter',[(11.35,-1.59,20.51),(11.35,18.71,20.48)],gutter_m)
    # Upper wash turns back under the gable projection and crosses the step
    # into the lower rear eave trough. The visible east downpipe is continuous.
    spout('Paddock roof step conductor',[(29.08,18.56,20.36),(29.10,18.56,19.86),(29.10,18.75,19.70)],gutter_m,.091)
    spout('Paddock roof west shoe and bypass',[(11.21,-1.48,20.39),(11.15,-1.37,19.95),(11.16,-.83,19.75)],gutter_m,.085)
    for title,x,toward in (('east',28.92,-1),('west',-.72,1)):
        xwall=x+.30*toward
        y=37.72
        spout('Paddock main '+title+' continuous downspout',[
            (x-.15*toward,y,19.65),(x-.15*toward,y,19.34),(xwall,y,18.89),
            (xwall,y,.52),(x-.10*toward,y,.29),(x-.25*toward,y,.27)],gutter_m)
    gutter('Paddock porch returned low eave gutter',[(29.02,-7.80,11.02),(29.02,-8.21,10.99),
        (-.83,-8.21,10.95),(-.83,-7.85,10.98)],gutter_m)
    spout('Paddock porch continuous conductor',[(28.4,-8.35,10.79),(28.4,-8.35,10.54),
        (28.13,-7.55,9.99),(28.13,-7.55,.44),(28.4,-7.82,.25)],gutter_m)
    gutter('Paddock eyebrow fascia gutter',[(24.90,-3.30,20.13),(15.39,-3.30,20.09)],gutter_m)
    spout('Paddock eyebrow conductor and lower-roof shoe',[(15.53,-3.43,19.98),(15.53,-3.43,19.60),
        (15.53,-1.10,19.05),(15.53,-1.10,12.03),(15.53,-1.34,11.84)],gutter_m)
    # Detached service garage. Gable rakes are not modeled as gutter runs.
    gutter('Paddock garage east eave',[(28.65,70.65,9.42),(28.65,45.35,9.38)],gutter_m)
    gutter('Paddock garage west eave',[(3.35,45.35,9.38),(3.35,70.65,9.43)],gutter_m)
    for title,x,toward in (('east',28.65,-1),('west',3.35,1)):
        spout('Paddock garage '+title+' continuous leader',[(x-.16*toward,46.55,9.24),(x-.16*toward,46.55,9.06),
              (x+.46*toward,46.55,8.43),(x+.46*toward,46.55,.39),(x+.02*toward,46.55,.21)],gutter_m,.089)
    bpy.context.view_layer.update()
    for x,y,z,direc in [(31,15,.24,(-1,0,0)),(31,22,1.18,(-1,0,0)),
                         (-2,24,.57,(1,0,0)),(15,42,.92,(0,-1,0))]:
        o,p=ray((x,y,z),direc)
        assert o is not None and 'limestone stem' in o.name,(o,p)


def belmont():
    zinc=material('Belmont folded zinc coping and discreet rainwater metal',(.125,.142,.147),.41,.41)
    liner=material('Belmont graphite concealed membrane channel',(.047,.057,.060),.78,.13)
    reveal=material('Belmont cement side panel shadow joint',(.20,.207,.194),.84)
    frame=material('Belmont warm anodized rain-shoe and terrace grate',(.135,.089,.054),.55,.38)
    # Continuous coping all the way around. Add the inner membrane collection
    # line within the parapet, not a dangling eave gutter on a modern deck.
    for b in ((.02,-.18,28.13,.48,38.37,28.33),(28.77,-.18,28.13,29.30,8.76,28.33),
              (28.40,8.69,28.13,28.85,38.37,28.33),(28.41,8.54,28.13,29.30,8.78,28.33),
              (.03,37.94,28.13,28.84,38.46,28.33),(.03,-.18,28.13,29.29,.49,28.31)):
        box('Belmont joined perimeter metal coping',b,zinc)
    sectioned('Belmont continuous concealed parapet channel',
        [(.54,.64,28.15),(28.69,.64,28.15),(28.69,37.75,28.13),(.54,37.75,28.13)],
        ((-.09,.007),(-.04,.007),(-.04,-.10),(.19,-.10),(.19,.004),(.23,.004),(.23,-.15),(-.09,-.15)),
        liner,closed=True)
    # The conductor turns out of the right rear parapet return and remains
    # inside the fit envelope. The front retains clean lines and no fake gutter.
    box('Belmont rear parapet scupper sleeve',(28.52,37.41,27.97,28.80,37.86,28.18),zinc)
    box('Belmont side scupper shadow opening',(28.784,37.48,28.025,28.807,37.788,28.13),liner)
    spout('Belmont concealed gutter outlet and rear rain leader',[(28.61,37.63,28.06),(28.785,37.63,28.06),
           (28.786,37.63,27.65),(28.785,37.63,21.42),(28.785,37.63,12.13),(28.785,37.63,.51),
           (28.88,37.76,.25)],zinc,.086)
    for z in (5.5,10.7,15.9,21.1):
        box('Belmont recessed leader wall clip',(28.59,37.51,z,28.87,37.75,z+.056),zinc)
    # Narrow slot drain follows the existing recessed deck, leaving the
    # threshold and nosing unmoved. Its right-end drop connects visibly.
    box('Belmont flush terrace slot drain and outlet',(1.92,.447,12.865,27.29,.615,12.885),liner)
    for i in range(65):
        x=2.00+i*.382
        box('Belmont drain slot crossbar',(x,.447,12.88,x+.023,.615,12.9),frame)
    spout('Belmont terrace outlet concealed behind cheek',[(27.17,.525,12.84),(27.34,.525,12.6),
          (27.62,.525,12.34),(28.71,1.72,12.34),(28.73,1.72,11.28),(28.73,1.72,.45),(28.82,1.77,.24)],zinc,.063)
    # Millwork panel grain and restrained cement horizontal joints break up the
    # uninterrupted rear third of the original monolithic side wall.
    for name,seed,amp in [('fiber cement',471,.10),('lower cement',831,.085),
                          ('Belmont pale greige architectural cement panel',493,.09),
                          ('Belmont golden thermally finished wood',657,.14)]:
        m=bpy.data.materials.get(name)
        if m:finish_grain(m,seed,amp)
    # V3's right upper wall behind the terrace didn't close the shell; a ray
    # from the right hit the opposite x=.66 ft wall. Rebuild it on the existing
    # plan edge, with sealed rainscreen joints and no added room openings.
    box('Belmont closed right upper envelope weather barrier',
        (28.26,8.63,11.57,28.57,38.31,28.20),reveal)
    panels=[material('Belmont articulated side cement panel '+str(i),tuple(c*f for c in (.288,.297,.286)),.81)
            for i,f in enumerate((.89,.96,1.02,1.08))]
    for i,panel in enumerate(panels): finish_grain(panel,660+i,.13)
    edges=(8.64,12.83,17.02,21.21,25.4,29.59,33.78,38.31)
    for i,(a,b) in enumerate(zip(edges,edges[1:])):
        for j,(z,Z) in enumerate(((11.61,17.11),(17.11,22.62),(22.62,28.17))):
            box('Belmont true fiber-cement rainscreen side panel',
                (28.54,a+.021,z+.024,28.684+.019*((i+j)%3),b-.021,Z-.024),panels[(i+2*j)%4])
    for b in ((28.57,8.60,11.58,29.18,8.71,28.16),(28.63,38.24,11.58,28.76,38.34,28.16)):
        box('Belmont wrapped cement corner return',b,panels[2])
    bpy.context.view_layer.update()
    for y in (9.8,16,24,32,37.3):
        o,p=ray((33,y,21.5),(-1,0,0))
        assert o is not None and 28.56<p.x<28.79,(y,o,p)



def batch(original):
    groups={}
    for obj in bpy.context.scene.objects:
        if obj.type=='MESH' and obj not in original:
            groups.setdefault(obj.data.materials[0],[]).append(obj)
    for mat,objects in groups.items():
        if len(objects)==1:continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in objects:o.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        bpy.ops.object.join()
        bpy.context.object.name=mat.name+' assembly'


for slug in SLUGS or ['ga01','gh02']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/f'{slug}-v3.glb'))
    original=set(bpy.context.scene.objects)
    {'ga01':paddock,'gh02':belmont}[slug]()
    batch(original)
    bpy.context.view_layer.update()
    ps=[o.matrix_world@v.co/FT for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
    bbox=[[round(f(p[i] for p in ps),4) for i in range(3)] for f in (min,max)]
    print('FINAL REVISION BOUNDS',slug,bbox,flush=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/f'{slug}-v4.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
