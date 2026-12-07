"""Rebuild Dogwood's street geometry around the selected Landon reference composition.

Run: blender -b --python-exit-code 1 --python refine_dogwood_front.py -- PLACEMENT_DIR
Retains the original rear and floor datum (revision 5 three-dimensional street frontage). It is not a dimensioned survey of the builder design.
"""
import math
import pathlib
import random
import sys
import bpy
import bmesh
from mathutils import Vector

FT = .3048
root = pathlib.Path(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'mj01-v2.glb'))

def mesh(name, coords, faces, mat, *, uv=None, uvscale=4):
    g = bpy.data.meshes.new(name)
    g.from_pydata([[a*FT for a in p] for p in coords], [], faces)
    g.update()
    o = bpy.data.objects.new(name, g)
    bpy.context.collection.objects.link(o)
    if mat:
        g.materials.append(mat)
    if uv:
        layer = g.uv_layers.new()
        for p in g.polygons:
            for li in p.loop_indices:
                x,y,z = coords[g.loops[li].vertex_index]
                u,v = (x,z) if uv == 'front' else (x,y) if uv == 'roof' else (y,z)
                layer.data[li].uv = (u/uvscale,v/uvscale)
    return o

def box(name, a, mat, uv=None):
    x,y,z,X,Y,Z = a
    return mesh(name,[(A,B,C) for C in (z,Z) for A,B in [(x,y),(X,y),(X,Y),(x,Y)]],
        [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat,uv=uv)

def material(name, base, rough=.65, metal=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*base,1)
    p.inputs['Metallic'].default_value=metal
    p.inputs['Roughness'].default_value=rough
    return m

def masonry(name, base, mortar, cols, rows, thickness, rough=.77):
    rng=random.Random(name)
    m=material(name,base,rough)
    size=256
    img=bpy.data.images.new(name,width=size,height=size,alpha=False)
    img.colorspace_settings.name='sRGB'
    shades=[[rng.uniform(.79,1.17) for _ in range(cols)] for _ in range(rows)]
    surface=[]
    rgba=[]
    for j in range(size):
        yy=j*rows/size; row=int(yy)
        for i in range(size):
            xx=(i*cols/size+(.5 if row%2 else 0))
            distance=min(min(xx%1,1-xx%1),min(yy%1,1-yy%1)/.87)
            w=max(0,min(1,(distance-thickness)*40))
            k=shades[row][int(xx)%cols]*rng.uniform(.945,1.052)
            rgba.extend((*[min(1,c*w*k + d*(1-w)) for c,d in zip(base,mortar)],1))
            surface.append(w*.8+rng.random()*.14)
    img.pixels.foreach_set(rgba)
    img.pack()
    n=m.node_tree.nodes.new('ShaderNodeTexImage')
    n.image=img
    p=m.node_tree.nodes.get('Principled BSDF')
    m.node_tree.links.new(n.outputs['Color'],p.inputs['Base Color'])
    normal=bpy.data.images.new(name+' relief',width=size,height=size,alpha=False)
    normal.colorspace_settings.name='Non-Color'
    pixels=[]
    for j in range(size):
        for i in range(size):
            dx=(surface[j*size+(i-1)%size]-surface[j*size+(i+1)%size])*.72
            dy=(surface[((j-1)%size)*size+i]-surface[((j+1)%size)*size+i])*.72
            dz=1/math.sqrt(1+dx*dx+dy*dy)
            pixels.extend((.5+.5*dx*dz,.5+.5*dy*dz,.5+.5*dz,1))
    normal.pixels.foreach_set(pixels)
    normal.pack()
    node=m.node_tree.nodes.new('ShaderNodeTexImage')
    node.image=normal
    tangent=m.node_tree.nodes.new('ShaderNodeNormalMap')
    tangent.inputs['Strength'].default_value=.58 if rough < .8 else .48
    m.node_tree.links.new(node.outputs['Color'],tangent.inputs['Color'])
    m.node_tree.links.new(tangent.outputs['Normal'],p.inputs['Normal'])
    return m

brick=masonry('Warm sand wire-cut brick',(.633,.505,.375),(.68,.606,.504),6,17,.028)
stone=masonry('Cream coursed limestone',(.753,.708,.623),(.62,.575,.49),5,10,.035)
roof=masonry('Weathered charcoal architectural shingles',(.215,.198,.184),(.128,.120,.112),5,9,.024,.85)
ivory=material('Ivory painted trim',(.78,.737,.65),.48)
cabinet=material('Honey walnut front door',(.21,.097,.041),.46)
shutter=material('Tobacco plank shutters',(.25,.124,.063),.60)
shutter_gap=material('Shadow in shutter joints',(.18,.092,.052),.76)
reflect=material('Clear reflective glazing with mixed sky and interior',(.04,.076,.088),.105,.19)
# A synthetic gradient remains legible under the real-time renderer's diffuse sky.
# Shape and brightness vary per opening through an offset UV, not a facade photo.
reflection=bpy.data.images.new('Sky, foliage and room depths for glass',width=128,height=128,alpha=False)
reflection.colorspace_settings.name='sRGB'
rng_glass=random.Random(774)
pixels=[]
for j in range(128):
    y=j/127
    for i in range(128):
        x=i/127
        canopy=(math.sin(x*25)+math.cos(x*49+y*28)*.36+math.sin(x*112+y*147)*.18)
        skyline=.57+.12*canopy
        room=(math.cos(x*24+y*.3)*.035+.025) if y<.69 else 0
        tint=max(0,min(1, (y-skyline)*9))*.78+room+rng_glass.uniform(0,.022)
        foliage=.02*max(0,canopy)*(1-tint)
        pixels.extend((.19+tint*.46+foliage,.24+tint*.5+foliage,.245+tint*.62,1))
reflection.pixels.foreach_set(pixels);reflection.pack()
n=reflect.node_tree.nodes.new('ShaderNodeTexImage')
n.image=reflection
reflect.node_tree.links.new(n.outputs['Color'],reflect.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
curtain=material('Warm ivory linen visible at the jamb',(.22,.23,.18),.66)
gable_panel=material('Warm flax vertical gable board',(.56,.495,.366),.72)
gable_seam=material('Timber infill groove',(.37,.317,.221),.7)
sill=material('Buff precast sills',(.53,.452,.355),.69)
threshold=material('Warm brushed concrete',(.47,.443,.39),.83)
metal=material('Oil-rubbed bronze fixtures',(.09,.068,.045),.35,.45)
corner=material('Recess shadow',(.107,.087,.066),.92)
doorwhite=material('Ivory carriage garage paint',(.76,.742,.69),.53)
doorpanel=material('Inset garage panel ivory',(.685,.671,.626),.55)

# The V2 mesh batches material regions. Strip the street planes and old roof
# without stripping their shared material's side/rear triangles or apertures.
for ob in list(bpy.context.scene.objects):
    if ob.type != 'MESH':
        continue
    n=ob.name
    if n.startswith(('Dogwood bay','Shutter relief','Inset upper','Arched stone portico',
                    'Dogwood garage gable','Dogwood bonded ashlar','Central stone window stair bay front frame',
                    'Left masonry front wing slope','Left masonry front wing front shutter')):
        bpy.data.objects.remove(ob,do_unlink=True)
        continue
    if not n.startswith(('Left masonry front wing','Central stone window stair bay front')):
        continue
    b=bmesh.new()
    b.from_mesh(ob.data)
    cuts=[]
    for f in b.faces:
        pts=[ob.matrix_world@v.co/FT for v in f.verts]
        ys=[p.y for p in pts]; zs=[p.z for p in pts]
        if min(zs)>20.1:
            cuts.append(f)
        elif n.endswith('front window glazing'):
            cuts.append(f)
        elif ('mullion' in n or 'plinth' in n) and max(ys)<2.9:
            cuts.append(f)
        elif n.startswith('Central stone') and max(ys)<3.1:
            cuts.append(f)
        elif n.endswith('front') and (max(ys)<.48 or max(p.x for p in pts)<.28 or min(p.x for p in pts)>52.10):
            cuts.append(f)
    bmesh.ops.delete(b,geom=cuts,context='FACES')
    b.to_mesh(ob.data)
    b.free()

# Model street wall rectangles and openings as separate solids with recesses.
def wall(name,x,X,y,z,Z,openings,mat):
    xs=sorted({x,X,*[q for a,b,c,d in openings for q in (a,b)]})
    zs=sorted({z,Z,*[q for a,b,c,d in openings for q in (c,d)]})
    for a,b in zip(xs,xs[1:]):
        for c,d in zip(zs,zs[1:]):
            if any(u <= (a+b)/2 <= U and v <= (c+d)/2 <= V for u,U,v,V in openings):
                continue
            box(name,(a,y,c,b,y+.45,d),mat,'front')

def trim(name,x,y,z,X,Y,Z,m=ivory):
    return box(name,(x,y,z,X,Y,Z),m)

def glass(name,x,X,y,z,Z,columns=2,rows=2,shutters=False,soldier=False):
    trim(name+' inside recess',x,y+.31,z,X,y+.43,Z,corner)
    pane = box(name+' glazing',(x+.12,y+.266,z+.12,X-.12,y+.29,Z-.12),reflect,'front')
    jitter=(X+x)%1*.25
    for loop in pane.data.loops:
        q=pane.data.vertices[loop.vertex_index].co/FT
        pane.data.uv_layers.active.data[loop.index].uv=(jitter+(q.x-x)/(X-x)*.72,(q.z-z)/(Z-z))

    # Interior tones behind the outer trim, set back from the pane front.
    for i in range(columns):
        a=x+(X-x)*(i+.12)/columns
        b=x+(X-x)*(i+.175)/columns
        if (i+int(x))%2:
            trim(name+' interior curtain edge',a,y+.251,z+.2,b,y+.263,Z-.2,curtain)
    for a in (x,X-.15):
        trim(name+' jacket jamb',a,y-.09,z,a+.15,y+.28,Z)
    for a in (z,Z-.155):
        trim(name+' jacket rail',x+.15,y-.09,a,X-.15,y+.28,a+.155)
    for i in range(1,columns):
        c=x+(X-x)*i/columns
        trim(name+' mullion',c-.05,y-.018,z+.15,c+.05,y+.23,Z-.15)
    for i in range(1,rows):
        c=z+(Z-z)*i/rows
        trim(name+' muntin',x+.15,y-.019,c-.038,X-.15,y+.23,c+.038)
    trim(name+' sloped sill',x-.17,y-.30,z-.17,X+.17,y+.25,z+.02,sill)
    if soldier:
        # Segmental masonry header above squared operable sash.
        arch(name+' soldier-brick header',x-.18,X+.18,y-.10,Z+.03,.44,.71,brick,13)
    if shutters:
        for a in (x-1.42,X+.19):
            trim(name+' shutter',a,y-.126,z,a+1.24,y-.024,Z,shutter)
            for f in (.31,.66):
                trim(name+' shutter board joint',a+f,y-.138,z+.06,a+f+.022,y-.122,Z-.06,shutter_gap)
            for h in (z+.34,Z-.46):
                trim(name+' shutter strap',a+.04,y-.156,h,a+1.20,y-.128,h+.11,shutter)

def arch(name,x,X,y,spring,rise,thick,mat,count=15):
    # Wedge blocks with real radial joints and a constant-depth shadow return.
    cx=(x+X)/2
    rx=(X-x)/2
    for i in range(count):
        t=math.pi*(i+.025)/count
        T=math.pi*(i+.975)/count
        coords=[(cx+r*math.cos(a),yy,spring+h*math.sin(a))
                for yy in (y,y+.25) for a,r,h in [(t,rx,rise),(T,rx,rise),(T,rx+thick,rise+thick),(t,rx+thick,rise+thick)]]
        mesh(name,coords,[(0,1,2,3),(7,6,5,4),(0,4,5,1),(1,5,6,2),(3,2,6,7),(0,3,7,4)],mat,uv='front')

study=(4.6,12.3,2.66,8.81)
left=(6.47,10.72,12.63,18.48)
middle=(20.3,27.87,13.0,18.49)
right=(36.5,45.8,12.28,18.17)
entrance=(20.22,24.6,.65,8.78)
garages=[(31.08,40.088,.58,8.28),(42.446,51.499,.58,8.28)]
# Three street planes in model feet, not painted fake shadows.
study_y,bed_y,foyer_y,stair_y,garage_y=-.80,-2.80,1.955,2.55,-.08
belt=10.53
wall('Lower study street bay',0,16.8,study_y,.56,belt,[study],brick)
wall('Projecting upper gabled bedroom bay',0,16.8,bed_y,belt,20.72,[left],brick)
wall('Central recessed entrance wall',16.8,30.2,foyer_y,.56,belt,[entrance],stone)
wall('Central recessed stair glazing wall',16.8,30.2,stair_y,belt,20.72,[middle],stone)
wall('Garage-wing brick street wall',30.2,52.4,garage_y,.56,20.72,[*garages,right],brick)
# Full-depth solid returns at both interior corners. The upper study plane is
# more than five feet in front of the stair bay and two feet ahead of the lower study wall.
for x,y,Y,z,Z in [(16.32,study_y,foyer_y+.30,.56,belt),
                   (16.32,bed_y,stair_y+.30,belt,20.72),
                   (30.20,garage_y,foyer_y+.31,.56,belt),
                   (30.20,garage_y,stair_y+.31,belt,20.72)]:
    box('Full-depth brick façade return',(x,y,z,x+.46,Y,Z),brick,'side')
box('Left lower outside masonry return',(-.12,study_y-.09,.56,.38,study_y+.43,belt),brick,'front')
box('Left upper outside masonry return',(-.12,bed_y-.09,belt,.38,bed_y+.43,20.77),brick,'front')
box('Right front masonry return',(52.12,-.17,.56,52.53,.43,20.77),brick,'front')
trim('Depth of the bedroom bay underside',-.08,bed_y-.08,belt-.31,16.92,study_y+.32,belt+.03,sill)
trim('Brick wing exposed plinth',0,study_y-.14,.04,16.8,study_y+.42,.62,sill)
trim('Garage sill and slab edge',30.2,-.105,.02,52.4,.51,.59,threshold)
for (q,y,n,c,r,sh,so) in [(study,study_y,'Study',3,3,False,False),(left,bed_y,'Upper left',2,3,True,True),
                          (middle,stair_y,'Stair bay',2,3,False,False),(right,garage_y,'Upper right',2,3,True,True)]:
    a,b,c0,d=q
    glass(n,a,b,y,c0,d,c,r,sh,so)

# Rotate newly authored side assemblies without rotating the wall's UVs.
def side(rightward, x, y, Y, windows, start=.56, top=20.79):
    prior=set(bpy.context.scene.objects)
    label='Right' if rightward else 'Left'
    wall(label+' side masonry',y,Y,0,start,top,windows,brick)
    for i,(a,b,c,d) in enumerate(windows):
        glass(label+f' window {i+1}',a,b,0,c,d,2,2)
    if start<1:
        trim(label+' side plinth',y,-.15,.04,Y,.42,.62,sill)
    for ob in set(bpy.context.scene.objects)-prior:
        for v in ob.data.vertices:
            a,b,c=v.co
            v.co=((x*FT-b,a,c) if rightward else (x*FT+b,a,c))
        # Reflection only on the left. Reverse its faces to retain exterior normals.
        if not rightward:
            bm=bmesh.new()
            bm.from_mesh(ob.data)
            bmesh.ops.reverse_faces(bm,faces=list(bm.faces))
            bm.to_mesh(ob.data);bm.free()

side(False,0,study_y,43.7,[(5.2,9.3,3.07,8.1),(16.8,19.2,5.8,8.1),(32.2,37.5,3.03,8.08)],top=belt)
side(False,0,bed_y,43.7,[(5.2,9.3,12.95,18.0),(30.3,34.9,12.95,18.0)],start=belt)
side(True,52.4,-.08,43.608,[(31.1,36.5,3.03,8.08),(5.6,10.65,12.95,18.0),(30.4,35.5,12.95,18.0)])

# Narrow wood door and masonry arch, distinct from the covered left porch.
trim('Oak front door',20.29,1.71,.67,24.55,1.965,8.15,cabinet)
for a in (20.29,24.38):
    trim('Door frame',a,1.54,.64,a+.17,1.86,8.41,shutter)
trim('Door header',20.29,1.52,8.05,24.55,1.87,8.41,shutter)
trim('Arched entry recess',20.23,1.90,8.15,24.6,2.06,8.84,corner)
for a in (20.78,22.64):
    for h in (1.56,4.74):
        trim('Front door recessed panel',a,1.68,h,a+1.39,1.749,h+2.65,shutter)
trim('Bronze entry handset',23.88,1.53,3.24,24.04,1.71,3.74,metal)
for a,A in [(18.46,20.05),(24.78,26.35)]:
    box('Limestone entry jamb',(a,-3.7,.55,A,1.91,8.06),stone,'front')
arch('Limestone entry arch',20.05,24.78,-3.72,7.98,1.12,.74,stone)
trim('Entry raised slab',18.45,-5.4,0,26.39,2.39,.60,threshold)
trim('Central limestone plinth',16.8,1.89,0,30.2,2.4,.57,sill)
trim('Entry grade tread',19.65,-6.78,0,25.03,-5.4,.30,threshold)
# Each door sits 10 inches behind the masonry with real stone/brick jamb
# faces; keep the driveway's outside control point at the flush threshold.
leaf_y=.755
for a,b,z,Z in garages:
    box('Garage masonry jamb reveal left',(a-.14,garage_y,z,a+.012,leaf_y+.13,Z),brick,'side')
    box('Garage masonry jamb reveal right',(b-.012,garage_y,z,b+.14,leaf_y+.13,Z),brick,'side')
    box('Garage masonry lintel soffit',(a,garage_y,Z-.16,b,leaf_y+.12,Z+.015),brick,'front')
    trim('Garage paneled wood door',a,leaf_y,z,b,leaf_y+.33,Z,doorwhite)
    for xx in (a-.065,b-.055):
        trim('Garage recessed casing',xx,leaf_y-.09,z,xx+.12,leaf_y+.23,Z+.12)
    trim('Garage casing head',a-.065,leaf_y-.09,Z-.06,b+.065,leaf_y+.23,Z+.055)
    arch('Garage brick lintel',a-.13,b+.13,-.177,Z+.19,.23,.43,brick,18)
    for row in range(4):
        c=z+.18+(Z-z-.30)*row/4
        for col in range(4):
            x=a+.23+(b-a-.46)*col/4
            trim('Carriage inset panel',x+.10,leaf_y-.025,c+.08,x+(b-a-.46)/4-.10,leaf_y+.003,c+(Z-z-.30)/4-.08,doorpanel)
    for i in range(1,4):
        h=z+(Z-z)*i/4
        trim('Garage sectional reveal',a+.11,leaf_y-.024,h-.012,b-.11,leaf_y+.003,h+.012,shutter_gap)
    trim('Continuous garage threshold',a,-.192,z-.056,b,leaf_y+.15,z+.023,threshold)

# Thin roof sheets, clipped where a cross-gable meets the main slope.
def roofskin(name, coords):
    return mesh(name,coords,[tuple(range(len(coords)))],roof,uv='roof')
def rake(name,p,q,depth=.17,w=.28,mat=ivory):
    a=Vector(p); b=Vector(q); side=Vector((0,depth,0))
    d=Vector((-(b-a).z,0,(b-a).x)).normalized()*w/2
    coords=[tuple(v) for S in (Vector(),side) for v in (a-d+S,b-d+S,b+d+S,a+d+S)]
    return mesh(name,coords,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)

base=20.89
ridge=28.20
start=2.7
middle_y=21.75
back=44.55
# Hip the roof ends so no vertical rectangle protrudes above the gable silhouette.
ridge_left,ridge_right=14.3,40.25
LF,RF=(-.66,start,base),(53.03,start,base)
LB,RB=(-.66,back,base),(53.03,back,base)
LR,RR=(ridge_left,middle_y,ridge),(ridge_right,middle_y,ridge)
roofskin('Main hipped roof rear slope',[LR,RR,RB,LB])
roofskin('Main hipped roof front slope',[LF,RF,RR,LR])
roofskin('Main roof left hip',[LF,LR,LB])
roofskin('Main roof right hip',[RF,RB,RR])
for a,b in ((LF,RF),(LB,RB)):
    rake('Horizontal roof eave',a,b,.22,.26)
for x in (-.65,53):
    trim('Straight side fascia',x-.14,start,base-.38,x+.14,back,base-.04)
# Close the narrow horizontal wall band created by the higher new eaves.
box('West continuous roof seat',(-.002,bed_y,20.7,.45,43.7,base),brick,'side')
box('East continuous roof seat',(51.95,-.08,20.7,52.403,43.608,base),brick,'side')

def gable(name,X,C,W,y,z,Z,*,accent=True, max_back=middle_y):
    # Roof intersection is sampled where each straight rake meets the main roof.
    L=X
    H=W
    lp=(L,y,z); rp=(H,y,z); mid=(C,y,Z)
    def intersect(j):
        return min(max_back,max(y+.45,start+(j-base)*(middle_y-start)/(ridge-base)+.06))
    # Carry eave ends to the main hip; cap the high valley terminus.
    end_l=(L,max(start+.95,intersect(z)),z)
    end_r=(H,max(start+.95,intersect(z)),z)
    ml=(C,min(max_back,intersect(Z)),min(Z,ridge-.09))
    for suffix,tri in (('left rake',[lp,mid,ml]),('left valley',[lp,ml,end_l]),
                       ('right rake',[mid,rp,ml]),('right valley',[rp,end_r,ml])):
        roofskin(name+' '+suffix,tri)
    mesh(name+' brick tympanum',[(L+.18,y+.28,z-.35),(H-.18,y+.28,z-.35),(C,y+.28,Z-.29)],[(0,1,2)],brick,uv='front')
    for a,b in ((lp,mid),(mid,rp)):
        rake(name+' deep raking fascia',a,b,.33,.34)
    if accent:
        z1=z+(Z-z)*.58
        a,b=L+(C-L)*.58,H-(H-C)*.58
        mesh(name+' flax board infill',[(a,y+.264,z1),(b,y+.264,z1),(C,y+.264,Z-.24)],[(0,1,2)],gable_panel)
        for k in range(1,12):
            x=a+(b-a)*k/12
            top=Z-(Z-z)*abs(x-C)/(max(.1,(C-L) if x<C else (H-C)))-.26
            if top>z1:
                trim(name+' infill joint',x-.011,y+.254,z1,x+.011,y+.263,top,gable_seam)

        for a,b in [((C,y+.205,z1),(C,y+.205,Z-.25)),
                    ((L+(C-L)*.59,y+.205,z1),(H-(H-C)*.59,y+.205,z1)),
                    ((C,y+.205,z1),(C-(C-L)*.29,y+.205,z+(Z-z)*.69)),
                    ((C,y+.205,z1),(C+(H-C)*.29,y+.205,z+(Z-z)*.69))]:
            rake(name+' timber gable accent',a,b,.13,.245)
gable('Setback second left gable',1.1,13.35,25.25,4.9,21.26,31.24,accent=True,max_back=22.5)
gable('Street left gable',-.64,8.1,17.42,-3.60,20.9,28.69)
gable('Garage gable',29.66,41.22,53.03,-1.40,20.9,28.49)

# Continuous soffits occupy the eaves. They are real horizontal mesh, so
# both the outdoor angle and the front elevation show consistent occlusion.
trim('Projecting garage eave underside',29.72,-1.35,20.58,53.02,.32,20.88,sill)
trim('Upper bedroom eave underside',-.63,-3.56,20.58,17.4,-2.43,20.88,sill)
trim('Recessed center roof soffit',16.7,.67,20.57,30.48,2.86,20.89,sill)

# Real-width porch and a steeper center portico with under-eave shadow and columns.
roofskin('Left porch charcoal shed',[(-.61,-4.44,9.75),(18.35,-4.44,9.75),(18.35,.28,10.86),(-.61,.28,10.86)])
rake('Left porch full-width fascia',(-.64,-4.46,9.65),(18.38,-4.46,9.65),.41,.35)
trim('Left porch deck',.22,-4.2,.00,18.15,.32,.51,threshold)
for x in (.72,16.62):
    box('Masonry porch pier',(x-.56,-4.29,.49,x+.56,-3.18,2.22),brick,'front')
    trim('Stone pier cap',x-.64,-4.37,2.17,x+.64,-3.12,2.35,sill)
    coords=[(x+a,-3.73+b,z) for z,h in [(2.35,.42),(9.59,.31)] for a,b in [(-h,-h),(h,-h),(h,h),(-h,h)]]
    mesh('Tapered ivory porch column',coords,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],ivory)
for a,b in (((17.86,-4.54,9.64),(22.4,-4.54,13.05)),((22.4,-4.54,13.05),(27.55,-4.54,9.64))):
    c,d=tuple((a[0],2.13,a[2])),tuple((b[0],2.13,b[2]))
    roofskin('Limestone portico cross roof',[a,b,d,c])
    rake('Portico raking fascia',a,b,.28,.26)
mesh('Portico limestone triangle',[(18.25,-4.32,9.46),(27.23,-4.32,9.46),(22.4,-4.32,12.65)],[(0,1,2)],stone,uv='front')
trim('Portico limestone cornice',18.36,-4.1,9.14,26.6,-3.58,9.48,sill)

# Batch the authored pieces by material to keep lot-instance draw calls limited.
for ob in bpy.context.scene.objects:
    if ob.type!='MESH' or len(ob.data.materials)!=1 or ob.data.materials[0].name!='tanbrick':
        continue
    ob.data.materials[0]=brick
    layer=ob.data.uv_layers.active or ob.data.uv_layers.new()
    for p in ob.data.polygons:
        for li in p.loop_indices:
            q=ob.matrix_world@ob.data.vertices[ob.data.loops[li].vertex_index].co/FT
            layer.data[li].uv=(q.x/4,q.z/4)
names={m.name for m in [brick,stone,roof,ivory,cabinet,shutter,shutter_gap,reflect,curtain,gable_panel,gable_seam,sill,threshold,metal,corner,doorwhite,doorpanel]}
groups={n:[] for n in names}
for o in bpy.context.scene.objects:
    if o.type=='MESH' and len(o.data.materials)==1 and o.data.materials[0].name in names:
        groups[o.data.materials[0].name].append(o)
for n,os in sorted(groups.items()):
    if not os:continue
    bpy.ops.object.select_all(action='DESELECT')
    for o in os:o.select_set(True)
    bpy.context.view_layer.objects.active=os[0]
    bpy.ops.object.join()
    bpy.context.object.name='Dogwood · '+n
bpy.ops.object.select_all(action='DESELECT')
p=[ob.matrix_world@v.co/FT for ob in bpy.context.scene.objects if ob.type=='MESH' for v in ob.data.vertices]
print('BOUNDS FT',[[round(f(q[i] for q in p),4) for i in range(3)] for f in (min,max)],flush=True)
bpy.ops.export_scene.gltf(filepath=str(root/'mj01-v5.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
