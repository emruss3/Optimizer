"""Build the Warwick Tudor and Belmont Terrace rev3 exterior depth studies.

blender -b --python-exit-code 1 --python refine_green_hills_front_depth.py -- PLACEMENT_DIR [gh01|gh02]
Existing conditioned shells, slab/garage/entry datums and published fit extents
are retained. This pass adds exterior relief inside the existing envelope.
"""
from pathlib import Path
import sys
import bpy
from mathutils import Vector

FT=.3048
root,*slugs=sys.argv[sys.argv.index('--')+1:]
root=Path(root)


def material(name,color,rough=.7,metal=0.,emission=0.):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    p=mat.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*color,1)
    p.inputs['Roughness'].default_value=rough
    p.inputs['Metallic'].default_value=metal
    if emission:
        p.inputs['Emission Color'].default_value=(*color,1)
        p.inputs['Emission Strength'].default_value=emission
    return mat


def solid(name, vertices, faces, mat):
    m=bpy.data.meshes.new(name)
    m.from_pydata([[c*FT for c in p] for p in vertices], [], faces)
    m.update()
    o=bpy.data.objects.new(name,m)
    bpy.context.collection.objects.link(o)
    m.materials.append(mat)
    return o


def box(name,x,y,z,X,Y,Z,mat):
    a=[(i,j,k) for k in (z,Z) for i,j in ((x,y),(X,y),(X,Y),(x,Y))]
    return solid(name,a,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)


def pitched_hood(name,x,X,y,Y,z,Z,thick,mat):
    # Pitched, closed standing-seam hood, not a facade decal.
    v=[(i,j,k+d) for d in (-thick,0) for i,j,k in [(x,y,z),(X,y,z),(X,Y,Z),(x,Y,Z)]]
    return solid(name,v,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)


def ray(x,z,front=-22., y=1):
    scene=bpy.context.scene
    hit,p,_,_,o,_=scene.ray_cast(bpy.context.evaluated_depsgraph_get(),
        Vector((x,front,z))*FT,Vector((0,y,0)))
    return ((p.y/FT, o.name) if hit else (float('inf'),''))


def warwick():
    limestone=material('Tudor honed buff cut stone',(.55,.48,.38),.78)
    jamb=material('Tudor limestone relief edges',(.48,.40,.30),.77)
    sill=material('Tudor unpolished pale limestone',(.66,.57,.44),.71)
    bronze=material('Tudor blackened sash bronze',(.035,.027,.021),.33,.22)
    slate=material('Tudor charcoal standing seam',(.038,.044,.047),.51,.27)
    glass=material('Tudor warm-grey outer glazing',(.13,.18,.175),.19,.23)

    def bay(name,l,r,datum,depth,b,t,panes):
        # Wall rough openings stay where they are on the plan. The bay extends
        # from that wall with full side returns, a new recessed sash and a roof.
        face=datum-depth
        e=.47
        q=.28
        box(name+' stone left return',l-e,face,b,l,datum+.36,t,limestone)
        box(name+' stone right return',r,face,b,r+e,datum+.36,t,limestone)
        box(name+' coursed base',l-e,face,b-.77,r+e,datum+.36,b,limestone)
        box(name+' continuous stone lintel',l-e,face,t-.42,r+e,datum+.36,t+.06,limestone)
        box(name+' throat below recess',l-e-.14,face-.14,b-.21,r+e+.14,face+.43,b+.04,sill)
        box(name+' upper head shadow line',l-e-.10,face-.056,t-.338,r+e+.10,face+.03,t-.29,jamb)
        sx,sy,zz,ZZ=l+.12,face+q,b+.11,t-.43
        box(name+' recessed glass',sx,sy+.055,zz,r-.12,sy+.079,ZZ,glass)
        for i in range(panes+1):
            x=sx+(r-.12-sx)*i/panes
            box(name+' sash vertical',x-.062,sy-.025,zz,x+.062,sy+.063,ZZ,bronze)
        for z in [zz, zz+(ZZ-zz)*.42, zz+(ZZ-zz)*.77, ZZ-.15]:
            box(name+' sash horizontal',sx,sy-.025,z,r-.12,sy+.065,z+.069,bronze)
        # Cut stone joints terminate up the side returns rather than painting lines
        # at zero depth on the wall. Subtle colour and shadow changes at each block.
        for i in range(1,5):
            z=b+(t-b)*i/5
            for x in (l-e,r):
                box(name+' stone quirk', x-.014,face-.025,z,x+e+.014,face+.018,z+.023,jamb)
        lo,hi=l-e-.30,r+e+.30
        foot=face-.32
        pitched_hood(name+' pitched metal canopy',lo,hi,foot,datum+.34,t+.13,t+.67,.116,slate)
        for i in range(1,panes*2):
            x=lo+(hi-lo)*i/(panes*2)
            pitched_hood(name+' standing seam rib',x-.027,x+.027,foot+.027,datum+.31,
                t+.184,t+.724,.041,slate)
        box(name+' closed drip fascia',lo,foot-.014,t-.07,hi,foot+.116,t+.16,slate)
        return face

    left=bay('Warwick west gable projected oriel',6.1,13.6,0.,2.03,2.60,10.60,4)
    right=bay('Warwick east gable projected oriel',46.3,54.7,-9.6,.94,2.5,10.18,4)

    # Expose the siding cheek returns of the existing dormer, and cap it with a
    # separately pitched, thick metal eye-brow. The framed lite remains intact.
    for x in (46.0,57.14):
        box('Warwick dormer cheek vented standing jamb',x,-7.83,20.4,x+.19,-5.18,24.96,jamb)
    pitched_hood('Warwick dormer folded upper cap',45.78,57.56,-8.34,-4.73,25.17,25.46,.15,slate)
    box('Warwick dormer cant sill',45.88,-8.07,20.09,57.56,-6.33,20.38,limestone)

    # Deep inset opening remains the same 18-ft attached bay at y=16. Return
    # planes and the canopy give the eye something to measure against that recess.
    for x,X in [(65.77,66.18),(84.22,84.63)]:
        box('Warwick attached garage deep stone reveal',x,15.24,.18,X,16.53,8.47,limestone)
    pitched_hood('Warwick attached garage projecting eave',64.98,85.41,14.22,16.62,9.09,9.56,.15,slate)
    box('Warwick attached garage under-eave fascia',64.98,14.22,8.88,85.41,14.35,9.1,slate)

    bpy.context.view_layer.update()
    for x,z,plane,token in [(9.28,6.2,left+.33,'west gable projected oriel'),
                            (49.2,6.2,right+.33,'east gable projected oriel')]:
        y,hit=ray(x,z)
        assert y<plane+.11 and token in hit,(x,y,hit)
    for x in (67.1,75.2,83.3):
        y,hit=ray(x,5.24)
        assert 15.9<y<16.4 and 'panel' in hit.lower(),(x,y,hit)


def belmont():
    slate=material('Belmont blue charcoal box soffit and shadow lines',(.044,.057,.063),.73)
    cement=material('Belmont pale greige architectural cement panel',(.57,.54,.49),.84)
    walking=material('Belmont honed mineral walking surface',(.37,.345,.306),.79)
    copper=material('Belmont folded champagne-bronze fixtures',(.21,.115,.051),.34,.43)
    oak=material('Belmont golden thermally finished wood',(.44,.23,.099),.64)
    glass=material('Belmont terrace clear glazing with shallow sky tint',(.17,.235,.23),.265,.13)
    warm=material('Belmont warm interior wash',(.94,.535,.22),.48,emission=.16)
    bulb=material('Belmont recessed warm diffuser 2900K',(.96,.625,.286),.51,emission=1.8)
    frame=material('Belmont charcoal anodized door metal',(.046,.045,.040),.52,.25)
    upper=bpy.data.objects.get('Upper framed glazing aperture glass')
    if upper:
        upper.data.materials.clear()
        upper.data.materials.append(glass)

    # Shift neither sliding threshold nor structural cantilever; expose the real
    # eight-foot loggia with visible timber cheeks and a layered outer fascia.
    for x in (1.69,27.33):
        box('Belmont charcoal balcony interior cheek',x,.42,12.93,x+.18,8.35,23.68,slate)
        for k in range(8):
            y=.50+k*.97
            box('Belmont warm lining vertical board',x-.036 if x>10 else x+.15,y,13.,x+.015 if x>10 else x+.204,y+.94,23.59,oak)
    for lo,hi,z,Z in [(.04,1.66,12.65,23.73),(27.55,29.16,12.65,23.73),(.04,29.16,23.7,27.92)]:
        segments=8 if hi-lo>20 else 1
        for i in range(segments):
            a=lo+(hi-lo)*i/segments
            b=lo+(hi-lo)*(i+1)/segments
            box('Belmont ventilated front cement panel',a+.022,-.238,z,b-.022,-.108,Z,cement)
    box('Belmont integrated parapet coping',.02,-.243,27.98,29.18,.51,28.20,slate)
    box('Belmont projecting expression fascia',.05,-.239,11.88,29.15,1.14,12.74,cement)
    box('Belmont steel drip below cantilever',.06,-.244,11.76,29.14,-.03,11.91,slate)
    box('Belmont terrace continuous nosing',1.69,.024,12.77,27.53,.38,12.96,walking)
    box('Belmont fitted terrace decking',1.88,.33,12.789,27.32,8.43,12.87,oak)
    for i in range(18):
        y=.47+i*.44
        box('Belmont terrace deck seam',1.9,y,12.868,27.30,y+.014,12.875,slate)

    # The modeled front recess remains exactly 18 ft and pedestrian entry stays
    # separate; add the lintel liner, apron light fixtures and raised wall panels.
    for l,r in ((.55,1.),(4.91,5.51),(23.68,28.62)):
        for z,Z in ((.48,3.53),(3.575,7.46),(7.505,10.27)):
            box('Belmont cement garage facade panel',l,1.23,z,r,1.51,Z,cement)
    for lo,hi in ((5.31,5.59),(23.61,23.87)):
        box('Belmont garage aperture deep metal liner',lo,1.277,.39,hi,1.81,8.69,slate)
    box('Belmont recessed garage steel lintel',5.29,1.28,8.56,23.89,1.91,8.86,slate)
    box('Belmont entry header pocket',1.04,1.334,7.93,4.88,3.50,8.18,oak)
    for y,z,xx in ((3.43,23.69,(4.9,11.1,17.2,23.8)),(.85,11.71,(6.8,10.5,14.6,18.9,22.8)),(2.42,7.90,(2.9,))):
        for x in xx:
            box('Belmont deep recessed round-can trim',x-.16,y-.16,z-.09,x+.16,y+.16,z+.04,copper)
            box('Belmont can light frosted diffuser',x-.094,y-.094,z-.105,x+.094,y+.094,z-.065,bulb)
    # Backdrop within the original rooms is seen through the doors and never
    # scans as living area. Retain opening y=8.48 and original gallery links.
    for l,r in ((6.08,11.92),(17.10,22.94)):
        box('Belmont warm visible room return',l,10.77,12.94,r,10.85,19.08,warm)
        for x in (l+.09,(l+r)/2,r-.09):
            box('Belmont terrace articulated door mullion',x-.038,8.25,12.88,x+.038,8.52,19.1,frame)
        box('Belmont terrace upper lintel liner',l,8.245,18.98,r,8.51,19.16,frame)

    bpy.context.view_layer.update()
    assert 8.35<ray(8.,16,front=.4)[0]<8.64,ray(8.,16,front=.4)
    assert 1.7<ray(12.,4.21)[0]<2.02,ray(12.,4.21)
    assert 3.4<ray(2.9,4.21)[0]<3.7,ray(2.9,4.21)


def batch_new_pieces(existing):
    # Each finish gets one primitive. Hundreds of separately transformed
    # trim components would add draw calls on every placement.
    groups={}
    for ob in bpy.context.scene.objects:
        if ob.type=='MESH' and ob not in existing:
            groups.setdefault(ob.data.materials[0],[]).append(ob)
    for mat,objects in groups.items():
        if len(objects)<2:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        for ob in objects:
            ob.select_set(True)
        bpy.context.view_layer.objects.active=objects[0]
        bpy.ops.object.join()
        bpy.context.object.name=mat.name+' depth assembly'
        bpy.context.object.data.name=bpy.context.object.name

for slug in slugs or ['gh01','gh02']:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/f'{slug}-v2.glb'))
    existing=set(bpy.context.scene.objects)
    {'gh01':warwick,'gh02':belmont}[slug]()
    batch_new_pieces(existing)
    ps=[o.matrix_world@v.co for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
    print(slug,'v3 bounds ft',[[round(f(p[i] for p in ps)/FT,4) for i in range(3)] for f in (min,max)],flush=True)
    bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v3.glb'),export_format='GLB',
        export_texcoords=True,export_normals=True)
