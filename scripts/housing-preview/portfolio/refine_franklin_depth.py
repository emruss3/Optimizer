"""Give Conar/Hardeman's porch, upper frontage and garage genuine geometric depth.

blender -b --python-exit-code 1 --python refine_franklin_depth.py -- PLACEMENT_DIR
Uses published v2 files and preserves their conditioned-plan datum, step landings,
lot envelope and both operating garage thresholds.
"""
import pathlib
import sys
import math
import bpy
from mathutils import Vector

root = pathlib.Path(sys.argv[sys.argv.index('--')+1])
FT = .3048

def load(slug):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/f'{slug}-v2.glb'))

def material(name,rgb,rough=.7,metal=0.):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    n=m.node_tree.nodes['Principled BSDF']
    n.inputs['Base Color'].default_value=(*rgb,1)
    n.inputs['Roughness'].default_value=rough
    n.inputs['Metallic'].default_value=metal
    return m

def mesh(name,vertices,faces,m):
    data=bpy.data.meshes.new(name)
    data.from_pydata([[a*FT for a in p] for p in vertices],[],faces)
    data.update()
    ob=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(m)
    ob['authored_depth']=True
    return ob

def box(name,x,y,z,X,Y,Z,m):
    return mesh(name,[(a,b,c) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]],
        [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],m)

def profile(name, points, y,Y,m):
    n=len(points)
    return mesh(name,[(x,k,z) for k in (y,Y) for x,z in points],
       [tuple(range(n)),tuple(range(2*n-1,n-1,-1))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],m)

def arch(name,a,b,z,r,top,y,Y,m):
    points=[]
    for i in range(21):
        u=i/20
        points.append((a+u*(b-a),z+r*math.sqrt(max(0,1-(2*u-1)**2))))
    points += [(b,top),(a,top)]
    return profile(name,points,y,Y,m)

def sweep_front(prefixes, offsets):
    for ob in bpy.context.scene.objects:
        if ob.type!='MESH' or not ob.name.startswith(prefixes):
            continue
        orient=ob.matrix_world.copy()
        inv=orient.inverted()
        for v in ob.data.vertices:
            p=(orient@v.co)/FT
            dy=offsets(*p)
            if abs(dy)>1e-8:
                p.y+=dy
                v.co=inv@(p*FT)
        ob.data.update()

def ramp(t,lo,hi):
    return max(0,min(1,(t-lo)/(hi-lo)))

def sloping_front(name,a,b,y,Y,z,Z,depth,m):
    v=[(a,y,z),(b,y,z),(b,Y,Z),(a,Y,Z)]
    return mesh(name, v+[(x,j,k-depth) for x,j,k in v],
        [(0,1,2,3),(7,6,5,4),(4,5,1,0),(5,6,2,1),(6,7,3,2),(7,4,0,3)],m)

def slope_x(name,x,X,j,J,z,Z,depth,m):
    v=[(x,j,z),(X,j,Z),(X,J,Z),(x,J,z)]
    return mesh(name,v+[(a,b,c-depth) for a,b,c in v],
        [(0,1,2,3),(7,6,5,4),(4,5,1,0),(5,6,2,1),(6,7,3,2),(7,4,0,3)],m)

def portico_cross_beams(xs,front,back,z,paint,soffit):
    for x in xs:
        box('Projecting porch joist with real soffit shadow',x-.105,front,z-.16,x+.105,back,z+.06,paint)
        box('Porch joist recessed field',x-.074,front+.03,z-.175,x+.074,back-.04,z-.165,soffit)
    box('Projecting continuous inner porch header',xs[0]-.6,front+.22,z-.39,xs[-1]+.6,front+.63,z+.03,paint)

def brackets(xs,y,h,m):
    for x in xs:
        box('Frieze bracket shadow return',x-.115,y,h-.42,x+.115,y+.49,h+.07,m)
        box('Frieze bracket bottom step',x-.078,y+.105,h-.57,x+.078,y+.45,h-.37,m)

def compact():
    mats={}
    for ob in bpy.context.scene.objects:
        if ob.type=='MESH' and ob.get('authored_depth'):
            mats.setdefault(ob.data.materials[0].name,[]).append(ob)
    for name,obs in mats.items():
        if len(obs)<2: continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in obs:o.select_set(True)
        bpy.context.view_layer.objects.active=obs[0]
        bpy.ops.object.join()
        bpy.context.object.name='Depth geometry • '+name

def conar():
    load('fr01')
    white=material('Conar cream-painted architectural trim',(.76,.73,.66),.59)
    warm=material('Conar warm porch ceiling',(.56,.505,.42),.84)
    dark=material('Conar standing-seam charcoal',(.047,.054,.057),.56,.22)
    darkedge=material('Conar forged fascia shadow drip',(.023,.030,.032),.62,.32)
    def upper(x,y,z):
        # Step the upper front volume forward, but keep the ground-floor door and
        # lower windows exactly on the approved datum.  Left hip is independent.
        return -.87*ramp(x,24.7,26.3)*ramp(z,13.6,16.6)*(1-ramp(y,-.93,3.15))
    sweep_front(('Deep left hip wing front','Window aperture depth return','Inset upper reveal',
        'Deep left hip wing hipped slope','Upper gable vent'),upper)

    # Real continuous ventilated roof deck over the wrap gallery, joined to the
    # old valley body. The original porch slab, columns and stairs stay.
    a,b,y,Y=24.17,52.62,-10.29,-1.33
    xpeak=29.6
    def left_edge(j): return xpeak-(2.8-1.6*(j-y)/(Y-y))
    def right_edge(j): return xpeak+(3.12-1.55*(j-y)/(Y-y))
    # Divide roof skins at the gable valley so no standing seam floats across it.
    for j,J in zip([y+i*(Y-y)/11 for i in range(11)],[y+i*(Y-y)/11 for i in range(1,12)]):
        z=12.48+(j-y)/(Y-y)*1.28
        Z=12.48+(J-y)/(Y-y)*1.28
        for x,X,yx,Yx in [(a,left_edge(j),a,left_edge(J)),(right_edge(j),b,right_edge(J),b)]:
            vs=[(x,j,z),(X,j,z),(Yx,J,Z),(yx,J,Z)]
            mesh('Conar actual standing-seam gallery roof skin',vs,[(0,1,2,3)],dark)
    for x in [24.5+1.34*i for i in range(21)]:
        for j,J in [(y,Y)]:
            if 27.0<=x<=32.95: continue
            sloping_front('Conar projecting gallery standing-seam ribs',x-.045,x+.045,j,J,
                12.54,13.82,.07,darkedge)
    # Wrap roof slopes outward across the 6-foot side gallery, rather than
    # presenting a single square fascia to the street corner.
    slope_x('Conar folded wrap gallery roof surface',45.92,52.61,-1.33,7.61,14.31,13.27,.14,dark)
    for j in [-.94, .65,2.24,3.83,5.42,7.01]:
        slope_x('Conar standing seams across return roof',46.03,52.58,j-.04,j+.04,14.36,13.33,.065,darkedge)
    box('Conar deep front double fascia',24.16,-10.44,12.08,52.64,-10.15,12.46,white)
    box('Conar stepped front drip edge',24.16,-10.47,12.42,52.64,-10.12,12.53,darkedge)
    box('Conar populated return roof fascia',52.39,-1.33,12.83,52.65,7.65,13.30,white)
    arch('Conar curved entry gallery beam',26.72,32.53,10.51,1.32,12.33,-10.01,-9.38,white)
    arch('Conar recessed secondary inner entry arch',26.97,32.28,10.74,1.29,12.26,-9.32,-9.06,warm)
    portico_cross_beams([26.34,33.49,37.1,40.7,44.3,47.9,51.45],-9.9,-1.64,11.87,white,warm)
    brackets([24.9,34.4,39.6,44.5,49.45],-10.41,12.17,white)
    # Shadowed lintels on the raised gable and the slightly shallower hip wing.
    for x,X,y in [(6.68,13.51,-.33),(33.18,39.12,-2.10)]:
        box('Conar raised stone window forward sill',x,y-.20,15.07,X,y+.22,15.27,white)
    # Alley threshold stays at +69 ft. Boxed reveals shadow the operating leaves.
    for a,b in [(15,31),(33.5,42.5)]:
        for x in (a-.22,b):
            box('Conar garage boxed masonry reveal',x,68.86,.13,x+.22,69.26,7.90,warm)

def hardeman():
    load('fr02')
    white=material('Hardeman painted square millwork',(.78,.752,.692),.61)
    soffit=material('Hardeman underside porch return',(.51,.47,.392),.85)
    dark=material('Hardeman dark gutter',(.031,.032,.033),.66,.32)
    brick=material('Hardeman projecting brick stair cap',(.36,.274,.21),.89)
    def upper(x,y,z):
        # The prominent upper-right gable is ~1.35 ft ahead of the left bay.
        return -1.36*ramp(x,10.35,12.28)*ramp(z,14.65,16.27)*(1-ramp(y,-.17,3.7))
    sweep_front(('Traditional two-story square front','Inset upper reveal and header shadow','Shutter relief',
        'Traditional two-story square hipped slope','Attic inset panel louvre'),upper)
    # Close the original raised shell to grade. It used to float behind
    # the porch when seen from the side. Tuck the skirt under the wall's
    # drip so it does not change the existing fit envelope.
    skirt=material('Hardeman continuous raised foundation',(.35,.284,.232),.87)
    mortar=material('Hardeman recessed foundation bed joints',(.236,.205,.181),.90)
    box('Hardeman continuous side and rear foundation',.07,.02,0,30.94,37.96,3.102,skirt)
    for i in range(1,8):
        z=i*.385
        for x in (.065,30.94):
            box('Hardeman bed joint relief',x,.14,z,x+.009,37.90,z+.027,mortar)
    # Ground-floor y datum and stoop landing remain untouched. These
    # millwork arches sit out at the original column line.
    for a,b in [(.78,10.18),(10.55,20.68),(21.12,30.69)]:
        arch('Hardeman real elliptical porch bay opening',a,b,11.32,1.69,13.64,-7.49,-6.89,white)
        arch('Hardeman inner arch reveal depth',a+.12,b-.12,11.43,1.65,13.54,-6.92,-6.60,soffit)
    portico_cross_beams([.53,4.09,7.65,11.21,14.77,18.33,21.89,25.45,29.01,30.98],
                        -7.42,-.38,13.19,white,soffit)
    box('Hardeman triple fascia forward return',-.84,-7.82,13.43,31.94,-7.31,13.76,white)
    box('Hardeman continuous front shadow reveal under gutter',-.84,-7.95,13.69,31.94,-7.58,13.82,dark)
    brackets([.48,1.08,9.98,10.58,20.64,21.24,30.20,30.8],-7.72,13.47,white)
    # Stepped upper priory bay: substantive corner casing on the projected
    # upper gable, recessed sill beneath each actual upper window.
    for a,b,y in [(4.52,9.71,-.32),(16.46,23.98,-1.60)]:
        box('Hardeman deep upper glazing sill',a,y-.27,16.42,b,y+.26,16.63,white)
    # Thickness on the existing stair nosings, without extending the route.
    for i in range(6):
        y=-11.49+i*.69
        z=(i+1)*(2.68/6)
        box('Hardeman exposed stair masonry nosings',3.01,y+.04,z-.047,10.75,y+.19,z+.018,brick)
    # Real shadow under accessory door lintels retains the original rear datum.
    for a,b in [(1.5,17.5),(19.5,28)]:
        box('Hardeman garage framed head recess',(a-.06),71.69,7.47,b+.06,72.11,7.66,soffit)
        for x in (a-.11,b):
            box('Hardeman garage jamb boxed return',x,71.70,.15,x+.11,72.16,7.54,white)

for slug,build in [('fr01',conar),('fr02',hardeman)]:
    if sys.argv[sys.argv.index('--')+2:] and slug not in sys.argv[sys.argv.index('--')+2:]: continue
    build()
    compact()
    bpy.context.view_layer.update()
    ps=[o.matrix_world@v.co for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
    print(slug,'bounds model feet',[[round(fn(p[i] for p in ps)/FT,5) for i in range(3)] for fn in (min,max)])
    bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v3.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
