"""Build exterior revisions from the original authored GLBs.

blender -b --python revise.py -- PATH_TO_EXTRACTED_SOURCE HOUSE_ID
Outputs revision-2.glb and street-revision-2.jpg under HOUSE_ID.
"""
import pathlib
import sys
import os
import bpy
from mathutils import Vector

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import lighting as light

root, slug = sys.argv[sys.argv.index('--') + 1:]
root = pathlib.Path(root) / slug
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / 'building.glb'))
scene = bpy.context.scene
light.rng = light.random.Random(87)
light.fx = {}
light.fields = light.defaultdict(lambda: ([], []))
mat = light.mat
metal = (58, 60, 59)
trim = (224, 219, 206)
gray = (188, 181, 167)
roof_color = (76, 76, 72)
wood = (124, 83, 53)

def mesh(name, vertices, faces, surface, rgb, bevel=0):
    g = bpy.data.meshes.new(name)
    g.from_pydata(vertices, [], faces)
    g.update()
    ob = bpy.data.objects.new(name, g)
    scene.collection.objects.link(ob)
    ob.data.materials.append(mat(surface, rgb))
    if bevel:
        mod = ob.modifiers.new('Profile edge', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
    return ob

def box(name, x, X, y, Y, z, Z, surface, rgb, bevel=.003):
    assert x < X and y < Y and z < Z, name
    a = [(x,y,z),(X,y,z),(X,Y,z),(x,Y,z)]
    return mesh(name, a + [(u,v,Z) for u,v,_ in a],
                [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],
                surface, rgb, bevel)

def plate(name, top, depth, surface, rgb):
    if sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(top, top[1:]+top[:1])) < 0:
        top=list(reversed(top))
    n = len(top)
    verts = top + [(x,y,z-depth) for x,y,z in top]
    return mesh(name, verts, [tuple(range(n)),tuple(range(2*n-1,n-1,-1))]
                + [(j,n+j,n+(j+1)%n,(j+1)%n) for j in range(n)], surface, rgb)

def remove(*names):
    for name in names:
        ob = bpy.data.objects.get(name)
        if ob is None or ob.type != 'MESH':
            raise ValueError(f'Expected source geometry {name}')
        bpy.data.objects.remove(ob, do_unlink=True)

def cap(name, x, lo, hi, z, pitch, rgb=roof_color):
    for sign in (-1,1):
        offset = .102 * sign
        plate(name + (' west' if sign < 0 else ' east'),
              [(x,lo,z+.015),(x,hi,z+.015),(x+offset,hi,z+.009-abs(offset)*pitch),
               (x+offset,lo,z+.009-abs(offset)*pitch)], .014, 'residential-shingle', rgb)

def stair(name, x, X, y, Y, count, rise):
    # Extrude one stair profile. Stacked solid boxes fight along their coplanar side faces.
    section=[(y,0)]
    for j in range(count):
        a=y+(Y-y)*j/count
        b=y+(Y-y)*(j+1)/count
        section.extend(((a,(j+1)*rise),(b,(j+1)*rise)))
    section.append((Y,0))
    n=len(section)
    verts=[(u,v,z) for u in (x,X) for v,z in section]
    sides=[(j+n,(j+1)%n+n,(j+1)%n,j) for j in range(n)]
    mesh(name,verts,[tuple(range(n)),tuple(reversed(range(n,2*n))),*sides],
         'residential-brick',(188,177,157))

def head(name, x, X, y, z):
    plate(name + ' drip flange', [(x,y-.088,z-.011),(X,y-.088,z-.011),
          (X,y+.018,z),(x,y+.018,z)], .014, 'metalwork', metal)
    box(name + ' vertical counterflashing', x,X,y-.019,y+.003,z-.005,z+.117,
        'metalwork', metal)

def eave(name, x, X, y, z, rgb=trim):
    # Lining is a formed channel (bottom, outer lip, rear flange), not a solid bar.
    box(name + ' gutter bottom',x,X,y-.055,y+.031,z-.073,z-.057,'metalwork',rgb)
    box(name + ' gutter outer lip',x,X,y-.059,y-.041,z-.065,z,'metalwork',rgb)
    box(name + ' gutter rear flange',x,X,y+.024,y+.042,z-.065,z+.008,'metalwork',rgb)
    for a in (x,X-.016):
        box(name + ' end cap',a,a+.016,y-.055,y+.037,z-.061,z-.008,'metalwork',rgb)

def entry(name, x, X, pivot, y, bottom, top):
    # Split the aperture into a true framed, glazed leaf, independent sidelight, and transom.
    door_top=min(bottom+2.37,top-.08)
    box(name+' stone threshold',x+.008,X-.008,y-.156,y+.083,bottom-.018,bottom+.018,'residential-ashlar',gray)
    for a,b in ((x,x+.052),(pivot-.03,pivot+.033),(X-.052,X)):
        box(name+' entry jamb',a,b,y-.072,y+.071,bottom+.014,top,'wood',metal)
    box(name+' head',x,X,y-.071,y+.071,top-.057,top,'wood',metal)
    box(name+' transom rail',x+.052,X-.052,y-.060,y+.054,door_top-.028,door_top+.034,'wood',metal)
    a,b=x+.061,pivot-.046
    z0,z1=bottom+.741,door_top-.251
    for Z0,Z1 in ((bottom+.027,z0),(z1,door_top-.036)):
        box(name+' oak rail',a,b,y-.037,y+.035,Z0,Z1,'wood',wood)
    for A,B in ((a,a+.15),(b-.156,b)):
        box(name+' oak stile',A,B,y-.037,y+.035,z0,z1,'wood',wood)
    box(name+' door glass in cut opening',a+.15,b-.156,y+.005,y+.013,z0,z1,'glass',(242,248,250),0)
    box(name+' recessed panel',a+.13,b-.13,y-.045,y-.036,bottom+.16,z0-.14,'wood',(97,63,43))
    box(name+' sidelight',pivot+.034,X-.052,y+.006,y+.014,bottom+.133,door_top-.028,'glass',(242,248,250),0)
    box(name+' sidelight kick rail',pivot+.033,X-.052,y-.036,y+.037,bottom+.025,bottom+.133,'wood',metal)
    if top-.058>door_top+.035:
        box(name+' separate transom glass',x+.054,X-.053,y+.006,y+.013,door_top+.034,top-.057,'glass',(242,248,250),0)
    box(name+' lever rose',b-.075,b-.043,y-.062,y-.033,bottom+1.00,bottom+1.076,'metalwork',metal)
    box(name+' lever',b-.136,b-.049,y-.085,y-.050,bottom+1.025,bottom+1.048,'metalwork',metal)

# x extent, street camera side, entry walk bounds and stair location, and (optional) front garage approach.
if slug == 'br01':
    width, height, direction = 22, 10, -1
    walk = (13.02,14.92,-1.807)
    garages = ()
    remove('Central entry gable front window glazing.002',
           *(f'Central entry gable front frame mullion.{n:03}' for n in range(10,13)),
           *(f'Central entry gable front glazing rail.{n:03}' for n in range(6,9)))
    entry('Lockwood',12.878,14.737,14.068,-.303,.257,3.078)
    cap('Lockwood living gable cap',3.048,-.192,9.641,9.367,.96)
elif slug == 'mj01':
    width, height, direction = 15.05, 8.6, 1
    walk = (5.78,7.72,-1.645)
    garages = ((9.285,11.875,-.071),(12.185,14.789,-.071))
    for i,(x,X) in enumerate(((9.357,11.802),(12.259,14.716))):
        remove('Occupied garage wing front garage face'+('' if i==0 else '.001'))
        name=f'Dogwood bay {i+1}'
        for a in (x-.018,X-.012):
            box(name+' recessed jamb lining',a,a+.034,-.108,.060,.190,2.526,'wood',gray)
            box(name+' compression seal',a+.014,a+.029,-.071,-.046,.199,2.521,'metalwork',metal)
        box(name+' recessed header',x-.012,X+.011,-.115,.060,2.522,2.563,'wood',gray)
        box(name+' bottom seal',x,X,-.064,-.027,.197,.218,'metalwork',metal)
        for course in range(4):
            z=.221+course*.573
            box(name+' sectional panel',x+.021,X-.021,-.037,.041,z,z+.561,'wood',trim)
            for j in range(2):
                a=x+.15+j*(X-x)/2
                b=a+(X-x)/2-.300
                box(name+' raised panel perimeter',a,b,-.062,-.034,z+.105,z+.465,'wood',(214,209,196))
                box(name+' raised panel face',a+.038,b-.038,-.074,-.060,z+.148,z+.421,'wood',trim)
    # Alternating long and short blocks are wrapped around the two returns in the original stone bay.
    for index,z in enumerate([.225+i*.171 for i in range(34)]):
        depth=.20 if index%2 else .115
        width_a=.115 if index%2 else .24
        rgb=((178,168,150),(163,155,142),(188,178,158),(154,149,137))[index%4]
        for side,edge in ((-1,5.046),(1,9.280)):
            a,b=(edge-.019,edge+width_a) if side==-1 else (edge-width_a,edge+.019)
            box('Dogwood bonded ashlar front return',a,b,.421,.527,z,z+.153,'residential-ashlar',rgb,.008)
            a,b=(edge-.019,edge+.014) if side==-1 else (edge-.014,edge+.019)
            box('Dogwood bonded ashlar side return',a,b,.521,.521+depth,z,z+.153,'residential-ashlar',rgb,.008)
    cap('Dogwood garage gable cap',12.040,-.216,11.750,8.399,.742)
elif slug == 'fr02':
    width, height, direction = 9.9, 10.15, -1
    walk=(.896,3.298,-3.502)
    garages=()
    remove('Traditional two-story square front window glazing',
           *('Traditional two-story square front '+kind+suffix for kind in ('frame mullion','glazing rail')
             for suffix in ('','.001','.002')),
           'Physical porch stair',*(f'Physical porch stair.{i:03}' for i in range(1,6)))
    entry('Hardeman',1.113,3.124,2.317,-.027,.985,3.703)
    stair('Hardeman solid-profile porch stair',.896,3.298,-3.502,-2.240,6,.136)
    # Roof is sound but the opaque roof plate formerly stopped in the wall without a metal transition.
    head('Hardeman porch headwall',-.065,9.54,-.077,4.508)
    eave('Hardeman full-width front',-.25,9.723,-2.37,4.206)
    for x in (-.252,9.697):
        plate('Hardeman closed side fascia return',
              [(x,-2.373,4.211),(x+.028,-2.373,4.211),(x+.028,.008,4.512),(x,.008,4.512)],
              .096,'wood',trim)
    box('Hardeman intermediate porch landing',.896,3.298,-3.695,-3.502,.012,.042,'concrete',gray)
else:
    assert slug=='fr01',slug
    width, height, direction = 16.05, 10.85, 1
    walk=(7.955,10.196,-3.587)
    garages=()
    remove('Deep front gallery shed','Return gallery at the corner shed','Deep front gallery fascia',
           'Return gallery at the corner fascia','Portico gable at stairs eave','Portico gable at stairs eave.001',
           'Deep front gallery slab','Return gallery at the corner slab',
           'Deep front gallery masonry base','Return gallery at the corner masonry base',
           'Physical porch stair','Physical porch stair.001','Physical porch stair.002')
    stair('Conar solid-profile porch stair',7.955,10.196,-3.587,-2.957,3,.129)
    gallery_outline=[(7.468,-2.957),(15.941,-2.957),(15.941,2.316),
                     (13.564,2.316),(13.564,-.366),(7.468,-.366)]
    plate('Conar continuous bonded gallery plinth',[(x,y,.514) for x,y in gallery_outline],
          .514,'residential-brick',(187,178,158))
    plate('Conar continuous stone deck cap',[(x,y,.536) for x,y in gallery_outline],
          .035,'residential-ashlar',(201,196,184))
    # The two original gallery slabs occupied the same plane. Split the new plane at the actual gable intersection.
    y0,y1=-3.075,-.351
    gallery=lambda y: 3.786+(y-y0)*.126
    gable=lambda x: 4.537-abs(x-9.019)*.57
    bank=lambda y, side: 9.019+side*(4.537-gallery(y))/.57
    def deck(name, poly):
        plate('Conar '+name,[(x,y,gallery(y)) for x,y in poly],.070,'residential-shingle',roof_color)
    deck('west clipped gallery deck',[(7.358,y0),(bank(y0,-1),y0),(bank(-.442,-1),-.442),
                                     (bank(-.442,-1),y1),(7.358,y1)])
    deck('east clipped gallery deck',[(bank(y0,1),y0),(16.051,y0),(16.051,y1),
                                     (bank(-.442,1),y1),(bank(-.442,1),-.442)])
    deck('gallery deck behind gable',[(bank(-.442,-1),-.442),(bank(-.442,1),-.442),
                                    (bank(-.442,1),y1),(bank(-.442,-1),y1)])
    deck('single return gallery deck',[(13.67,y1),(16.051,y1),(16.051,2.332),(13.67,2.332)])
    for i,(a,b,u,v) in enumerate(((15.743,15.901,-.640,-.469),(15.743,15.901,1.768,1.939))):
        remove('Return porch classical column'+('' if i==0 else '.001'))
        ceiling=gallery((u+v)/2)-.071
        box('Conar return porch square column',a,b,u,v,.536,ceiling,'wood',trim)
        box('Conar return porch head block',a-.020,b+.020,u-.019,v+.019,ceiling-.119,ceiling+.011,'wood',trim)
    for sign in (-1,1):
        a,b=bank(y0,sign),bank(-.442,sign)
        poly=[(a-.055,y0,max(gallery(y0),gable(a-.055))+.014),
              (a+.055,y0,max(gallery(y0),gable(a+.055))+.014),
              (b+.055,-.442,max(gallery(-.442),gable(b+.055))+.014),
              (b-.055,-.442,max(gallery(-.442),gable(b-.055))+.014)]
        # Fold the valley tape at its actual centerline, rather than bridging the fold with one court.
        c=(a,y0,gallery(y0)+.014);d=(b,-.442,gallery(-.442)+.014)
        plate('Conar gallery-to-gable valley lining',[poly[0],c,d,poly[3]],.010,'metalwork',metal)
        plate('Conar gallery-to-gable valley lining',[c,poly[1],poly[2],d],.010,'metalwork',metal)
    eave('Conar west gallery',7.358,bank(y0,-1),y0-.012,3.774)
    eave('Conar return gallery',bank(y0,1),16.051,y0-.012,3.774)
    head('Conar portico headwall',bank(-.442,-1),bank(-.442,1),-.432,4.101)
    cap('Conar portico ridge cap',9.019,-3.167,-.442,4.537,.57)

bpy.ops.export_scene.gltf(filepath=str(root/'revision-2.glb'),export_format='GLB',export_apply=True)
if os.environ.get('PORTFOLIO_ASSET_ONLY'):
    sys.exit(0)

# The road and landscape are illustrative, never part of the building file.
light.pad('grass',(109,129,78),-56,-50,142,130,-.011)
light.pad('asphalt',(71,70,67),-57,-18,141,9,-.034)
for x in range(-45,65,2):
    light.pad('concrete',(180,175,162),x,-6.94,1.986,1.34,.027)
    light.pad('concrete',(184,178,165),x,-8.94,1.986,.24,.058)
a,b,y=walk
light.pad('concrete',(192,185,170),a,-5.60,b-a,y+5.60,.027,.037)
if garages:
    a,b,y=garages[0][0],garages[-1][1],garages[0][2]
    light.pad('concrete',(188,181,166),a,-8.95,b-a,y+8.95,.041,.198)
# Dogwood's portico was modeled as a single raised step. Bridge from grade with a low tread.
if slug=='mj01':
    light.pad('concrete',(190,184,169),5.78,-1.998,1.94,.355,.100)
for x,y,rad in [(-.68,-.61,.52),(width+.53,-.38,.56),(width+1.3,2.3,.53),(-2.2,2.5,.66)]:
    light.pad('soil',(65,48,36),x-.5,y-.52,1,1.05,-.001)
    light.leaves(x,y,.31,rad,530,.061)
for x,y,z,r in [(-6.5,4.6,9.4,3.5),(width+7.3,5.9,10.8,4.0),(-4,18.2,11.1,3.8),(width+7.1,18.3,11.3,4.1)]:
    light.taper((x,y,0),(x+.24,y+.18,z*.86),z*.022,.05)
    for k in range(13):
        angle=k*2.4
        d=r*light.rng.uniform(.23,.72)
        X=x+d*light.cos(angle); Y=y+d*light.sin(angle); Z=z*light.rng.uniform(.56,1.03)
        light.taper((x+.08,y+.1,z*light.rng.uniform(.45,.67)),(X,Y,Z),.10,.025)
        light.leaves(X,Y,Z,r*.51,385,.133)
light.finish_scene(scene,light.fields)
for ob in scene.objects:
    if ob.type=='MESH' and ob.data.materials and ob.data.materials[0].name=='roof':
        ob.data.materials[0]=mat('residential-shingle',roof_color)
# Directional sun grazing the façade makes reveals visible without crushing the porch shadows.
sun=bpy.data.lights.new('Raking afternoon sun','SUN')
sun.energy=2.62
sun.angle=.073
sun.color=(1,.947,.871)
ob=bpy.data.objects.new('Raking afternoon sun',sun);scene.collection.objects.link(ob)
ob.rotation_euler=Vector((-direction*.39,.64,-.71)).to_track_quat('-Z','Y').to_euler()
c=bpy.data.cameras.new('Street camera');c.lens=39
cam=bpy.data.objects.new('Street camera',c);scene.collection.objects.link(cam)
distance=max(20,width*1.32+3)
cam.location=(width*.50+direction*distance*.42,-distance,3.65 if slug!='fr01' else 4.4)
cam.rotation_euler=(Vector((width*.50,-.05,height*.45))-cam.location).to_track_quat('-Z','Y').to_euler()
scene.camera=cam
scene.render.engine='CYCLES'
scene.render.threads_mode='FIXED'
scene.render.threads=int(os.environ.get('PORTFOLIO_THREADS','4'))
scene.cycles.samples=int(os.environ.get('PORTFOLIO_SAMPLES','25'))
scene.cycles.use_adaptive_sampling=True
scene.cycles.adaptive_min_samples=8
scene.cycles.adaptive_threshold=.068
scene.cycles.use_denoising=False
scene.cycles.max_bounces=6
scene.cycles.transmission_bounces=4
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.render.resolution_x=1700
scene.render.resolution_y=1120
scene.render.resolution_percentage=int(os.environ.get('PORTFOLIO_SCALE','100'))
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=96
scene.render.filepath=str(root/'street-revision-2.jpg')
bpy.ops.render.render(write_still=True)
