"""Render a native UHD image from a single authored exterior model.

blender -b --python-exit-code 1 --python render_4k.py -- SOURCE_DIRECTORY HOUSE_ID
Each house directory provides building.glb or the approved revision-2.glb.
Optional third argument is the exact placement GLB to render, without material substitution.
"""
import hashlib
import json
import re
import os
import pathlib
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import lighting as light

directory, slug, *exact = sys.argv[sys.argv.index('--')+1:]
folder = pathlib.Path(directory) / slug
folder.mkdir(parents=True,exist_ok=True)
current = folder / 'revision-2.glb'
revised = {'br01','fr01','fr02','mj01','mj02'}
model = pathlib.Path(exact[0]) if exact else current if slug in revised else folder / 'building.glb'
dogwood_depth = bool(exact) and model.name in ('mj01-v5.glb','mj01-v6.glb')
dogwood_v4 = dogwood_depth or bool(exact) and model.name == 'mj01-v4.glb'
dogwood_placed = dogwood_v4 or bool(exact) and model.name == 'mj01-v3.glb'
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(model))
scene = bpy.context.scene
warwick_court = scene.get('driveCourtFt') if slug=='gh01' else None
belmont_evening = slug=='gh02' and model.name=='gh02-v9.glb'
harpeth_street = slug=='br02' and model.name=='br02-v7.glb'
light.fields = light.defaultdict(lambda:([],[]))
light.rng = light.random.Random(41 + sum(map(ord,slug)))
light.fx = {}
mat = light.mat
def bb(node):
    ps=[node.matrix_world@Vector(v) for v in node.bound_box]
    return [(min(v[i] for v in ps),max(v[i] for v in ps)) for i in range(3)]
nodes = [o for o in scene.objects if o.type=='MESH']
bounds=[bb(o) for o in nodes]
xmin=min(b[0][0] for b in bounds); xmax=max(b[0][1] for b in bounds)
front=min(b[1][0] for b in bounds)
height=max(b[2][1] for b in bounds)
width=xmax-xmin
center=(xmin+xmax)/2
min_walk=front-.30
road=min_walk-6.3
walk_y=min_walk-2.1
light.pad('grass',((89,120,49) if dogwood_v4 else (103,122,70)),-75,-48,180,140,-.081 if warwick_court else -.016)
light.pad('asphalt',(70,69,66),-75,road-9.05,180,9.05,-.010)
for x in range(-60,71,2):
    light.pad('concrete',(189,183,172),x,walk_y-1.32,1.988,1.32,.026)
    if not dogwood_v4:
        light.pad('concrete',(178,174,163),x,road,1.987,.24,.038)
coordinated=bool(scene.get('coordinatedPlanFingerprint')) and slug in ('br02','gh01','gh02','mj01')
streeteye=any(o.name.startswith('Physical floor plate ') for o in nodes)
garage_nodes=[bb(o) for o in nodes if (o.get('openingKind')=='garage' or 'front garage face' in o.name.lower() or
              (slug=='gh02' and o.name=='Recessed garage door') or
              o.name.startswith('Dogwood bay') and 'recessed header' in o.name)]
# Build a driveway only for garage doors that actually face the street.
if warwick_court:
    # Connect the sample street to the same approach and inward door used by
    # the planner. This is an illustrative grade, not a parcel civil design.
    ft=.3048
    a,y,b,Y=[n*ft for n in warwick_court]
    dc=scene['driveCenterFt']*ft
    dw=scene['driveWidthFt']*ft
    g=light.pad
    paver=(177,166,149)
    g('concrete',paver,dc-dw/2,road-.025,dw,y-road+.035,.043,.044)
    g('concrete',paver,a,y,b-a,Y-y,.045,.045)
    for k in range(1,7):
        x=a+(b-a)*k/7
        g('concrete',(135,125,111),x,y,.012,Y-y,.046,thick=.003)
    for k in range(1,8):
        v=y+(Y-y)*k/8
        g('concrete',(135,125,111),a,v,b-a,.012,.046,thick=.003)
    # The pedestrian walk hugs the house side of the motor court, with the
    # model's existing stair landing at its end.
    g('concrete',(188,180,163),21.5*ft,walk_y,5.2*ft,-1.34*ft-walk_y,.029,-.056)
elif dogwood_placed:
    gx, gx2, gy, gz = [v*.3048 for v in (30.3,52.5,-.12,.58)]
    # Sample-lot paving includes the same garage pins and the outer grade tread.
    light.pad('concrete',(185,180,171),gx,road-.015,gx2-gx,gy-road+.015,.034,.026)
    if dogwood_v4:
        for x,w in [(-55,gx+55),(gx2,66-gx2)]:
            light.pad('concrete',(148,145,135),x,road,w,.22,.09)
        light.pad('concrete',(183,177,164),gx,road-.83,gx2-gx,.85,.009,.034)
    ramp_start=min_walk-.42
    light.pad('concrete',(185,180,171),gx,ramp_start,gx2-gx,gy-ramp_start,.032,gz)
    light.pad('concrete',(196,189,177),19.65*.3048,walk_y,5.38*.3048,-6.78*.3048-walk_y,.029,.035)
elif garage_nodes:
    gx=min(b[0][0] for b in garage_nodes)-.06
    gx2=max(b[0][1] for b in garage_nodes)+.06
    gy=min(b[1][0] for b in garage_nodes)
    gz=min(b[2][0] for b in garage_nodes)
    if coordinated:
        gz=.06
    elif slug=='mj01':
        gz=.199
    elif gz>.42:
        gz=.18
    light.pad('concrete',(185,180,171),gx,road-.015,gx2-gx,gy-road+.015,.034,gz-.004)
stairs=[bb(o) for o in nodes if 'stair' in o.name.lower() and ('physical porch' in o.name.lower() or 'solid-profile' in o.name.lower())]
if stairs:
    ent=min(stairs,key=lambda b:b[1][0])
    a,b=ent[0]; y=ent[1][0]
    light.pad('concrete',(196,189,177),a,walk_y,b-a,max(.7,y-walk_y),.029,.037)
elif warwick_court:
    pass
elif coordinated:
    frontEntries=[bb(o) for o in nodes if o.get('openingKind')=='entry' and o.get('floor')==0 and o.get('wallSide')=='front']
    if frontEntries:
        e=min(frontEntries,key=lambda b:b[1][0])
        a,b=e[0]
        light.pad('concrete',(196,189,177),a-.06,walk_y,b-a+.12,e[1][0]-walk_y,.026,.036)
elif slug=='mj02':
    light.pad('concrete',(190,181,170),8.07,walk_y,1.36,-.09-walk_y,.027,.181)
else:
    # If no true entry placement is identified, leave the illustrative sidewalk alone.
    ent=None
def plant_bed(x,y,w,d):
    light.pad('soil',(70,51,36),x,y,w,d,-.002)
    for i in range(int(w*3)+1):
        X=x+(i%max(1,int(w*3)))*.31+light.rng.uniform(.03,.19)
        Y=y+light.rng.uniform(.24,d-.1)
        R=light.rng.uniform(.18,.35)
        light.leaves(X,Y,R*.65,R,300,.062)
        if i%3==0:
            for k in range(16):
                a=light.rng.uniform(0,6.28)
                q=light.rng.uniform(.08,R)
                fz=light.rng.uniform(.10,R*.91)
                light.patch('petal',(210,203,163),[(X+q*light.cos(a)+u,Y+q*light.sin(a)+v,fz) for u,v in ((0,0),(.024,.025),(.045,.007))])
if dogwood_v4:
    plant_bed(xmin-.55,-1.61,5.32,.84)
    plant_bed(5.02,-1.52,.89,.82)
    plant_bed(xmax-.09,-.38,1.65,1.29)
    # The frontage remains open. Put layered, clustered crowns behind it, with
    # lower understory and warmer edge foliage instead of isolated dot trees.
    for i in range(35):
        x=-15+i*1.28
        y=18+light.rng.uniform(-1.6,3.8)
        z=light.rng.uniform(2.0,3.9)
        r=light.rng.uniform(1.3,2.8)
        light.leaves(x,y,z,r,640,.23)
        light.leaves(x+.35,y+.1,z*.6,r*.78,530,.19)
    trees=[(-7,12,10.6,3.7),(-3,17,11.7,4.5),(1,21,11.8,4.0),(6.9,25,13.7,5.0),
           (12,28,11.1,3.4),(19,19,12.5,4.6),(24.4,15.5,13.1,4.25),(29,23,11.2,3.5)]
    if dogwood_depth:
        trees.extend([(-8,1.5,10.7,4.15),(-11,6,12.9,4.6)])
else:
    for x,y,r in [(xmin-.50,1.3,.51),(xmax+.48,1.6,.66),(xmin-.66,4.6,.59),(xmax+.70,5.5,.62),
                  (xmin-1.7,-.45,.49),(xmax+1.13,-.57,.49)]:
        light.pad('soil',(62,48,38),x-.56,y-.58,1.12,1.1,-.009)
        light.leaves(x,y,.37,r,480,.073)
    trees=[(xmin-5,3.5,8.9,3.0),(xmax+6,6.9,10.4,3.5),(xmin-3.4,18.6,11.8,4.0),
           (xmax+5.9,19.1,12.4,4.5),(center-1,23.0,11.8,4.5)]
if warwick_court:
    plant_bed(.60,-.85,4.60,.86)
    plant_bed(17.3,-5.95,6.1,.86)
for x,y,z,r in trees:
    light.taper((x,y,0),(x+.25,y+.1,z*.89),z*.025,.047)
    for k in range(24 if dogwood_v4 else 15):
        t=k*2.4; q=r*light.rng.uniform(.12,.73)
        X=x+q*light.cos(t);Y=y+q*light.sin(t);Z=z*light.rng.uniform(.51,1.03)
        light.taper((x+.09,y+.11,z*light.rng.uniform(.44,.71)),(X,Y,Z),.104,.023)
        light.leaves(X,Y,Z,r*(.47 if dogwood_v4 else .52),750 if dogwood_v4 else 690,.137 if dogwood_v4 else .113)
light.finish_scene(scene,light.fields,rich=dogwood_v4)
if belmont_evening:
    from math import radians
    sky=next(n for n in scene.world.node_tree.nodes if n.bl_idname=='ShaderNodeTexSky')
    sky.sun_elevation=.12
    sky.dust_density=2.05
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.36
    def downlight(name, x, y, z, watts):
        data=bpy.data.lights.new(name,'SPOT')
        data.energy=watts
        data.color=(1,.70,.44)
        data.spot_size=radians(72)
        data.spot_blend=.71
        o=bpy.data.objects.new(name,data)
        scene.collection.objects.link(o)
        o.location=Vector((x,y,z))*.3048
    for i in range(7):
        downlight('Warm actual terrace fixture',3.55+i*4.91,1.85,20.17,54)
    for x in (18,23,28,33):
        downlight('Warm garage soffit study fixture',x,-.28,8.21,22)
for ob in ([] if exact else nodes):
    if ob.data.materials and ob.data.materials[0].name=='roof':
        ob.data.materials[0]=mat('residential-shingle',(69,70,69))
    elif ob.data.materials:
        # glTF cannot carry Blender procedural nodes. Restore the authored surface
        # from its benign material name, also used by the source revision script.
        authored=re.fullmatch(r'([a-z-]+)\((\d+), (\d+), (\d+)\)(?:\.\d+)?',ob.data.materials[0].name)
        if authored:
            kk,*rgb=authored.groups()
            ob.data.materials[0]=mat(kk,tuple(map(int,rgb)))
sun=bpy.data.lights.new('Daylight key','SUN')
sun.energy=.38 if belmont_evening else 3.65 if dogwood_v4 else 2.55
sun.color=(1,.952,.895)
sun.angle=.041 if dogwood_v4 else .052
ob=bpy.data.objects.new('Daylight key',sun);scene.collection.objects.link(ob)
side={'br01':-1,'br02':1,'fr01':1,'fr02':-1,'gh01':1,'gh02':-1,'mj01':1,'mj02':-1,'ga01':1,'ga02':-1}[slug]
ob.rotation_euler=Vector((.66,.62,-.77) if dogwood_v4 else (-.58,.57,-.74) if warwick_court else (-side*.44,.57,-.74)).to_track_quat('-Z','Y').to_euler()
cam_data=bpy.data.cameras.new('UHD street view')
cam_data.lens=42 if dogwood_depth else 38
cam=bpy.data.objects.new('UHD street view',cam_data);scene.collection.objects.link(cam)
if harpeth_street:
    # Keep the detached garage in the model and fit screen. Compose the
    # catalog view around the main street facade rather than the full site.
    center=48.5*.3048
    width=97*.3048
distance=max(width*1.18+7.1,height*2.16)
if warwick_court:
    # Look into the inward-facing overhead door and across the street dormer.
    cam.location=(center-distance*.37,front-distance*.77,1.78)
    cam_data.lens=35
elif streeteye:
    cam.location=(center+side*distance*.23,front-distance*.95,1.72)
elif dogwood_depth:
    cam.location=(center+distance*.48,front-distance*.89,1.95)
else:
    cam.location=(center+side*distance*(.13 if dogwood_placed or belmont_evening else .29),front-distance,3.1 if dogwood_placed else 3.15 if height<9.8 else 3.7)
cam.rotation_euler=(Vector((center+(1.65 if dogwood_depth else 0),front+.75,height*(.41 if warwick_court else .45)))-cam.location).to_track_quat('-Z','Y').to_euler()
scene.camera=cam
scene.render.engine='CYCLES'
scene.render.threads_mode='FIXED'
scene.render.threads=int(os.environ.get('PORTFOLIO_THREADS','3'))
scene.cycles.samples=int(os.environ.get('PORTFOLIO_SAMPLES','12'))
scene.cycles.use_adaptive_sampling=True
scene.cycles.adaptive_min_samples=4
scene.cycles.adaptive_threshold=.092
scene.cycles.use_denoising=False
scene.cycles.max_bounces=5
scene.cycles.diffuse_bounces=2
scene.cycles.glossy_bounces=2
scene.cycles.transmission_bounces=4
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.render.resolution_x=3840
scene.render.resolution_y=2160
scene.render.resolution_percentage=int(os.environ.get('PORTFOLIO_RESOLUTION_PERCENT','100'))
scene.render.image_settings.file_format='JPEG'
scene.render.image_settings.quality=97
scene.render.filepath=str(folder/'street-3840.jpg')
bpy.ops.render.render(write_still=True)
(folder/'street-3840.receipt.json').write_text(json.dumps({
    'model': model.name, 'model_sha256': hashlib.sha256(model.read_bytes()).hexdigest(),
    'width': scene.render.resolution_x*scene.render.resolution_percentage//100,
    'height': scene.render.resolution_y*scene.render.resolution_percentage//100,
    'renderer': 'Blender Cycles',
}, indent=2)+'\n')
