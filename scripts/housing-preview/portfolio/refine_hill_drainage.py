"""V4 roof-edge drainage and physically packed finish maps, dimensioned in model feet.

blender -b --python-exit-code 1 --python refine_hill_drainage.py -- PLACEMENT_DIR [br01 br02 gh01]
Each routed eave uses measured low roof edges in the V3 mesh. Existing building,
parking, thresholds and roof envelopes are retained. Architectural visualization
only: no claim about installed sizes, hydraulic capacity or drainage destination.
"""
import math
import random
from pathlib import Path
import sys
import bpy
from mathutils import Vector

FT = .3048
UP = Vector((0, 0, 1))
root, *slugs = sys.argv[sys.argv.index('--')+1:]
root = Path(root)
# Roof segment endpoints, outward unit direction, and downspout end wall corner
# (or roof drain for the locally stepped canopy/dormer).
RUNS = {
    'br01': [
      ('west-gable outside',(-.63,-.63,20.74),(-.63,31.63,20.74),(-1,0),(-.095,30.15,.24)),
      ('west-gable courtyard',(20.63,-.63,20.74),(20.63,11.,20.74),(1,0),(20.085,1.25,.24)),
      ('middle gable wing west',(25.37,-1.53,24.02),(25.37,35.75,24.02),(-1,0),(26.02,34.8,.24)),
      ('middle gable wing east',(52.03,2.48,24.02),(52.03,36.73,24.02),(1,0),(51.52,35.25,.24)),
      ('glass gallery garden',(51.03,38.78,22.93),(64.18,38.78,22.93),(0,1),(63.04,38.28,.24)),
      ('utility flank east',(76.83,3.58,12.52),(76.83,28.64,12.52),(1,0),(76.22,27.27,.24)),
      ('living canopy',(4.73,-1.66,10.29),(17.01,-1.66,10.29),(0,-1),(5.06,-.32,.28)),
      ('entry canopy',(41.80,-4.31,10.44),(49.25,-4.31,10.44),(0,-1),(48.84,-3.82,.82)),
      ('upper stone bay canopy',(26.91,-2.78,24.16),(40.98,-2.78,24.16),(0,-1),(27.22,-.82,.25)),
      ('garage court',(78.65,43.38,9.48),(78.65,70.60,9.48),(1,0),(78.11,69.18,.22)),
      ('garage garden',(51.35,43.38,9.48),(51.35,70.60,9.48),(-1,0),(51.89,69.18,.22))
    ],
    'br02': [
      ('west low wing',(-.63,6.40,14.17),(-.63,32.59,14.17),(-1,0),(-.085,31.08,.24)),
      ('breakfast wing',(24.37,1.21,17.36),(24.37,16.8,17.36),(-1,0),(24.91,2.87,.24)),
      ('main street eave',(38.05,4.37,25.8),(70.90,4.37,25.8),(0,-1),(70.01,4.91,.26)),
      ('main garden eave',(38.04,44.63,25.8),(70.94,44.63,25.8),(0,1),(69.91,44.12,.25)),
      ('east wing outer',(88.13,1.11,22.11),(88.13,40.92,22.11),(1,0),(87.53,39.66,.23)),
      ('far east wing',(97.63,12.82,14.16),(97.63,38.96,14.16),(1,0),(97.10,37.70,.25)),
      ('entry portico',(46.91,.74,10.97),(59.80,.74,10.97),(0,-1),(58.64,1.32,1.46)),
      ('garage west',(-42.65,42.41,9.48),(-42.65,71.57,9.48),(-1,0),(-42.12,69.83,.24)),
      ('garage east',(-17.35,42.41,9.48),(-17.35,71.57,9.48),(1,0),(-17.90,69.83,.24)),
      # Each extended dormer drains to a primary run via a stepped metal leader.
      ('dormer 1 west',(39.80,1.73,25.79),(39.80,5.30,25.79),(-1,0),(39.64,4.56,25.50)),
      ('dormer 2 west',(49.37,1.73,25.79),(49.37,5.30,25.79),(-1,0),(49.21,4.56,25.50)),
      ('dormer 3 east',(68.33,1.73,25.79),(68.33,5.30,25.79),(1,0),(68.47,4.56,25.50))
    ],
    'gh01': [
      ('west Tudor gable',(-.70,-.66,19.15),(-.70,47.72,19.15),(-1,0),(-.13,44.90,.24)),
      ('east Tudor gable',(28.70,-.66,19.15),(28.70,46.98,19.15),(1,0),(28.15,46.12,.24)),
      ('stone link front',(28.71,7.02,14.56),(37.20,7.02,14.56),(0,-1),(36.91,7.58,.24)),
      ('stone link garden',(28.71,43.92,14.56),(37.20,43.92,14.56),(0,1),(36.93,42.75,.24)),
      ('east main street eave',(36.68,-10.26,14.63),(63.75,-10.26,14.63),(0,-1),(62.84,-9.72,.23)),
      ('east main garden eave',(36.70,32.39,14.62),(63.72,32.39,14.62),(0,1),(61.8,31.61,.24)),
      ('west window hood',(5.36,-2.35,10.73),(14.34,-2.35,10.73),(0,-1),(5.63,-.22,.22)),
      ('east window hood',(45.57,-10.86,10.31),(55.42,-10.86,10.31),(0,-1),(54.92,-9.73,.24)),
      ('dormer brow',(45.82,-8.34,25.17),(57.50,-8.34,25.17),(0,-1),(57.3,-7.85,19.76)),
      ('garage street eave',(62.96,15.34,11.08),(87.78,15.34,11.08),(0,-1),(86.92,15.89,.24)),
      ('garage garden eave',(62.96,42.16,11.08),(87.78,42.16,11.08),(0,1),(86.95,41.52,.24)),
      ('garage lower awning',(65.01,14.22,9.09),(85.38,14.22,9.09),(0,-1),(84.97,15.68,.24))
    ]
}
# Clamp finish pieces to the already-approved plan envelopes. Keeping the downspout
# collector attached to the lower/outer edge, not to the ridge, is deliberate.
FIT = {'br01':(-.8,-6,78.8,70.7),'br02':(-42.7,0,97.9,71.7),'gh01':(-.83,-11.03,88.03,49.5)}

def material(name, color, rough, metallic=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*color,1)
    bs.inputs['Roughness'].default_value=rough
    bs.inputs['Metallic'].default_value=metallic
    return m

def strip(vs, faces, label, start, end, shape):
    """Sweep an open-top U-section with triangulated structural end caps."""
    n=len(shape)
    origin=len(vs)
    for endpt in (start,end):
        vs.extend(tuple(endpt+point) for point in shape)
    faces.extend(tuple(origin+j for j in q) for q in [
        tuple(range(n-1,-1,-1)),tuple(range(n,2*n)),
        *[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]])
    assert (end-start).length>0.02,label

def pipe(vs, faces, name, path, half_width=.105, half_depth=.092):
    # Shared cross-sections at bends guarantee no uncoupled runs or open ends.
    off=len(vs)
    for i,point in enumerate(path):
        either=path[min(len(path)-1,i+1)]-path[max(0,i-1)]
        t=either.normalized()
        u=t.cross(UP).normalized()
        if u.length<.05:
            u=Vector((1,0,0))
        v=t.cross(u).normalized()
        vs.extend(tuple(point+u*half_width*a+v*half_depth*b) for a,b in ((-1,-1),(1,-1),(1,1),(-1,1)))
    faces.append(tuple(off+j for j in (3,2,1,0)))
    for i in range(len(path)-1):
        q=off+i*4
        faces.extend((q+a,q+(a+1)%4,q+(a+1)%4+4,q+a+4) for a in range(4))
    q=off+(len(path)-1)*4
    faces.append(tuple(q+j for j in (0,1,2,3)))

def asset(slug, label, vertices, faces, m, runs):
    xmin,ymin,xmax,ymax=FIT[slug]
    for x,y,z in vertices:
        assert xmin-.001<=x<=xmax+.001 and ymin-.001<=y<=ymax+.001,(slug,label,x,y,z)
    data=bpy.data.meshes.new(label)
    data.from_pydata([tuple(v*FT for v in co) for co in vertices],[],faces)
    data.update()
    ob=bpy.data.objects.new(label,data)
    ob['joinedRunCount']=runs
    ob['physicalModeledDrainage']=True
    bpy.context.collection.objects.link(ob)
    data.materials.append(m)

def drainage(slug):
    metal=material('Folded rainwater metal • Graphite',(0.068,.061,.052),.39,.56)
    outlet=material('Rainwater outlets and elbow seams',(0.049,.043,.035),.49,.51)
    gutters, gfaces, pipes, pfaces, hubs, hfaces=[],[],[],[],[],[]
    xmin,ymin,xmax,ymax=FIT[slug]
    for name,p,q,out,d in RUNS[slug]:
        a,b,out,wall=Vector(p),Vector(q),Vector((*out,0)),Vector(d)
        length=(a-b).length
        a.z-=.19
        b.z-=.19
        if (a-wall).length<(b-wall).length:
            a,b=b,a
        a.z+=min(.08,.0015*length)
        # 4.8-inch trough, folded front bead; roof-side rear wall reaches the edge.
        # Translate minimally inward rather than changing the approved bounding width.
        outer=.21
        probe=b+outer*out
        over=max(xmin+.005-probe.x,probe.x-xmax+.005,ymin+.005-probe.y,probe.y-ymax+.005,0)
        a-=over*out
        b-=over*out
        shape=tuple(out*x+UP*z for x,z in [
            (-.18,.10),(-.18,-.16),(-.075,-.218),(.13,-.218),(.21,-.16),(.21,.066),
            (.172,.08),(.163,-.139),(.105,-.18),(-.06,-.18),(-.14,-.139),(-.14,.10)])
        strip(gutters,gfaces,name,a,b,shape)
        along=(b-a).normalized()
        throat=b-along*.23+out*.015
        top=throat-UP*.204
        spaced=Vector((wall.x,wall.y,top.z-.67))
        if top.z-wall.z<1.2:  # dormer roof collection, physically joins a receiving run
            path=[top, top-UP*.08, Vector((wall.x,wall.y,min(top.z-.11,wall.z)))]
        else:
            path=[top,top-UP*.24,spaced,wall+UP*.26,wall+out*.07]
        assert (path[0]-throat).length<.23 and all(path[i].z>=path[i+1].z-.01 for i in range(len(path)-1)),name
        pipe(pipes,pfaces,name,path)
        pipe(hubs,hfaces,'Coupled outlet '+name,[top+UP*.029,top-UP*.082],.142,.133)
        if top.z-wall.z>3:
            for frac in (.29,.65):
                strap=spaced.lerp(wall,frac)
                pipe(hubs,hfaces,'Folded strap '+name,[strap+UP*.063,strap-UP*.063],.131,.113)
    asset(slug,'Continuous open roof gutters',gutters,gfaces,metal,len(RUNS[slug]))
    asset(slug,'Coupled elbow downspouts',pipes,pfaces,metal,len(RUNS[slug]))
    asset(slug,'Gutter drop outlets and wall straps',hubs,hfaces,outlet,len(RUNS[slug]))

def image(name,size,values,noncolor=False):
    img=bpy.data.images.new(name,width=size,height=size,alpha=False)
    img.colorspace_settings.name='Non-Color' if noncolor else 'sRGB'
    img.pixels.foreach_set(values)
    img.pack()
    return img

def tex(m,img,port):
    t=m.node_tree.nodes.new('ShaderNodeTexImage')
    t.image=img
    bs=m.node_tree.nodes.get('Principled BSDF')
    m.node_tree.links.new(t.outputs['Color'],bs.inputs[port])
    return t

def stone_maps(slug,tint):
    sz=256
    rng=random.Random(slug+'_stone')
    shades=[[rng.uniform(.83,1.13) for col in range(4)] for row in range(7)]
    color,height=[],[]
    for j in range(sz):
        Y=j*7/sz
        row=int(Y)
        for i in range(sz):
            X=i*4/sz+(row%2)*.5
            dt=min(X%1,1-X%1,Y%1,1-Y%1)
            body=max(0,min(1,(dt-.019)*72))
            grain=rng.random()
            n=shades[row][int(X)%4]*(.95+grain*.08)
            color.extend((*[min(1,.53*(1-body)+k*n*body) for k in tint],1))
            height.append(.66*body+grain*.1)
    norms=[]
    for j in range(sz):
        for i in range(sz):
            dx=.67*(height[j*sz+(i-1)%sz]-height[j*sz+(i+1)%sz])
            dy=.67*(height[(j-1)%sz*sz+i]-height[(j+1)%sz*sz+i])
            dz=1/math.sqrt(1+dx*dx+dy*dy)
            norms.extend((.5+.5*dx*dz,.5+.5*dy*dz,.5+.5*dz,1))
    return image('Packed limestone course variation',sz,color),image('Packed mortar and stone relief',sz,norms,True)

def glazing_map(slug):
    sz=128
    rng=random.Random(slug+'_reflect')
    pix=[]
    for j in range(sz):
        y=j/(sz-1)
        for i in range(sz):
            x=i/(sz-1)
            skyline=.36+.12*math.sin(x*11)+.065*math.cos(x*31)+.026*math.sin(x*91+y*40)
            sky=max(0,min(1,(y-skyline)*8))
            canopy=(1-sky)*(.03+math.sin(x*19+y*7)*.014)
            veil=(.013+math.sin(x*26+y*2)*.009) if y<.4 else 0
            noise=.008*rng.random()
            pix.extend((.12+sky*(y*.27)+canopy+veil+noise,
                .153+sky*(y*.35)+canopy+veil+noise,.166+sky*(y*.43)+canopy+veil+noise,1))
    return image('Packed graduated glazing reflections',sz,pix)

def map_finish(slug):
    tint={'br01':(.73,.705,.645),'br02':(.79,.76,.695),'gh01':(.69,.64,.55)}[slug]
    wall=material('Regional ashlar • varied courses and relief',tint,.75)
    rgb,normal=stone_maps(slug,tint)
    tex(wall,rgb,'Base Color')
    n=wall.node_tree.nodes.new('ShaderNodeTexImage')
    n.image=normal
    b=wall.node_tree.nodes.new('ShaderNodeNormalMap')
    b.inputs['Strength'].default_value=.42
    wall.node_tree.links.new(n.outputs['Color'],b.inputs['Color'])
    wall.node_tree.links.new(b.outputs['Normal'],wall.node_tree.nodes.get('Principled BSDF').inputs['Normal'])
    glass=material('Glazing • varied sky/interior return',(.08,.11,.125),.21,.22)
    tex(glass,glazing_map(slug),'Base Color')
    for ob in list(bpy.context.scene.objects):
        if ob.type!='MESH' or len(ob.data.materials)!=1:
            continue
        name=ob.data.materials[0].name.lower()
        look=' '.join((name,ob.name.lower()))
        is_glass=('glass' in name or 'glazing' in name) and not any(x in look for x in ('lamp','opal','privacy'))
        is_wall=name in {'limestone','sawn warm white limestone','tudor honed buff cut stone',
            'estate warm-cut limestone','pale ivory brick','stone','creambrick','stone-wall','ivorybrick'}
        if not (is_glass or is_wall): continue
        vi=[ob.matrix_world@v.co/FT for v in ob.data.vertices]
        uv=ob.data.uv_layers.active or ob.data.uv_layers.new()
        for p in ob.data.polygons:
            n=ob.matrix_world.to_3x3()@p.normal
            axis=max(range(3),key=lambda i:abs(n[i]))
            seq=(1,2) if axis==0 else (0,2) if axis==1 else (0,1)
            for li in p.loop_indices:
                x,y=(vi[ob.data.loops[li].vertex_index][a] for a in seq)
                if is_glass:
                    t=.11+(.031*x)%1
                    h=.16+(.062*y)%1
                else:
                    t,h=x/4.7,y/3.2
                uv.data[li].uv=(t,h)
        ob.data.materials[0]=glass if is_glass else wall

for slug in slugs or RUNS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/f'{slug}-v3.glb'))
    map_finish(slug)
    drainage(slug)
    bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v4.glb'),export_format='GLB',
        export_texcoords=True,export_normals=True,export_extras=True)
