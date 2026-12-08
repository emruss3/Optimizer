"""Generate the plan-coordinated Belmont and Warwick releases.
vite-node scripts/housing-preview/portfolio/exportCoordinatedGeometry.ts /tmp/plans.json
blender -b --python-exit-code 1 --python scripts/housing-preview/portfolio/build_coordinated_exteriors.py -- /tmp/plans.json public/home-designs/middle-tennessee/placement
Floor coordinates are in feet, positive y away from the street. Opening holes cut the actual shell.
"""
from pathlib import Path
import json
import sys
import bpy
from mathutils import Vector

schedules, root = map(Path,sys.argv[sys.argv.index('--')+1:])
FT=.3048
FACES=((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))

def mesh(name,points,faces,mat):
    data=bpy.data.meshes.new(name)
    data.from_pydata([tuple(c*FT for c in p) for p in points],[],faces)
    data.update()
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    data.materials.append(mat)
    uv=data.uv_layers.new()
    for f in data.polygons:
        across,vert=[i for i in range(3) if i!=max(range(3),key=lambda n:abs(f.normal[n]))]
        for loop in f.loop_indices:
            point=points[data.loops[loop].vertex_index]
            uv.data[loop].uv=(point[across]/5.7,point[vert]/3.4)
    return obj

def box(name,x,y,z,X,Y,Z,mat):
    if not (x<X and y<Y and z<Z): raise ValueError((name,x,y,z,X,Y,Z))
    return mesh(name,[(a,b,c) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],FACES,mat)

def sortedrun(axis,name,lo,hi,at,AT,z,Z,mat):
    if hi-lo<.001 or abs(at-AT)<.001 or Z-z<.001: return None
    a,A=sorted((at,AT))
    return box(name,*( (lo,a,z,hi,A,Z) if axis=='x' else (a,lo,z,A,hi,Z) ),mat)

def make_gable(name,x,y,X,Y,eave,ridge,wall,cover,metal,drain_to_ground=False):
    m=(x+X)/2
    # A single solid roof cap, rakes and separate shallow eave returns.
    p=[(x-.57,y-.62,eave),(m,y-.62,ridge),(X+.57,y-.62,eave),
       (x-.57,Y+.62,eave),(m,Y+.62,ridge),(X+.57,Y+.62,eave)]
    mesh(name+' roof',p+[(a,b,c+.16) for a,b,c in p],
         [(0,3,4,1),(1,4,5,2),(6,7,10,9),(7,8,11,10),(0,1,7,6),(1,2,8,7),
          (3,9,10,4),(4,10,11,5),(0,6,9,3),(2,5,11,8)],cover)
    # Triangular enclosure closes the unoccupied roof, never an extra floor.
    for i,(side,inside) in enumerate(((y,y+.42),(Y,Y-.42))):
        mesh(f'{name} blind gable {i}',[(x,side,eave-.06),(X,side,eave-.06),(m,side,ridge),
             (x,inside,eave-.06),(X,inside,eave-.06),(m,inside,ridge)],
             [(0,2,1),(3,4,5),(0,1,4,3),(1,2,5,4),(2,0,3,5)],wall)
    for i,v in enumerate((x-.62,X+.52)):
        box(f'{name} eave gutter {i}',v,y-.60,eave-.18,v+.12,Y+.61,eave+.06,metal)
        if drain_to_ground:
            # Gutters slope toward the rear collection points. Keep drops off the entry and court.
            box(f'{name} heel drop {i}',v,Y+.14,.20,v+.115,Y+.26,eave-.04,metal)
            box(f'{name} shoe {i}',v-.015,Y+.13,.19,v+.13,Y+.48,.33,metal)

def materials(slug):
    get=bpy.data.materials.__getitem__
    if slug=='gh01':
        return dict(wall=get('Regional ashlar • varied courses and relief'), trim=get('Tudor unpolished pale limestone'),
          roof=get('roof'), frame=get('darkbronze'), glass=get('Glazing • varied sky/interior return'),
          entry=get('oak'), garage=get('Court door painted bronze'), slab=get('Garage and landing honed concrete'),
          metal=get('Folded rainwater metal • Graphite'), timber=get('oak'), warm=get('cream'))
    return dict(wall=get('Belmont articulated side cement panel 0'), trim=get('Belmont warm mineral cast surround'),
      roof=get('Belmont graphite concealed membrane channel'), frame=get('Belmont charcoal anodized door metal'),
      glass=get('Belmont terrace thin clear room-view glazing'), entry=get('Entry oak'),
      garage=get('Belmont satin charcoal flush sectional'), slab=get('Belmont honed mineral walking surface'),
      metal=get('Belmont folded zinc coping and discreet rainwater metal'),
      timber=get('Belmont longitudinal honey timber above terrace'),warm=get('Belmont recessed warm diffuser 2900K'))

def build(slug, plan):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/f'{slug}-v6.glb'))
    mat=materials(slug)
    for o in list(bpy.context.scene.objects):
        if o.type in ('MESH','EMPTY'): bpy.data.objects.remove(o,do_unlink=True)

    def walls(level,f):
        z,top=f['z'],f['top']
        apertures=f['openings']
        used=set()
        for j,w in enumerate(f['walls']):
            axis,side,at,s,e=[w[k] for k in ('axis','side','at','start','end')]
            inward=1 if side in ('front','left') else -1
            choices=[]
            for n,o in enumerate(apertures):
                if o.get('axis','x')!=axis or abs(o['y']-at)>.08 or o['x1']<s-.08 or o['x2']>e+.08: continue
                assert n not in used,(slug,level,n)
                lo,hi=max(s,o['x1']),min(e,o['x2'])
                kind=o['kind']
                sill=z+(.14 if kind=='garage' else .04 if kind=='entry' else 2.55)
                head=min(top-.72,z+(8.15 if kind=='garage' else 8.66 if kind=='entry' else 8.31))
                choices.append((lo,hi,sill,head,n,o))
                used.add(n)
            choices.sort(key=lambda p:p[0])
            name=f'Exterior wall {level:02} {j:02}'
            line=lambda label,a,b,bottom,peak: sortedrun(axis,name+' '+label,a,b,at,at+inward*.54,bottom,peak,mat['wall'])
            prev=s
            for lo,hi,sill,head,n,o in choices:
                assert lo>=prev-.01,(slug,n,w)
                line('solid',prev,lo,z,top)
                line('sill wall',lo,hi,z,sill)
                line('header wall',lo,hi,head,top)
                tag=f'Plan aperture {level:02} {n:02} {o["kind"]}'
                def detail(suffix,a,b,bottom,peak,off,depth,material):
                    return sortedrun(axis,tag+' '+suffix,a,b,at+inward*off,at+inward*(off+depth),bottom,peak,material)
                color=mat['glass'] if o['kind']=='window' or o.get('motion')=='slide' else mat[o['kind']]
                closure=detail('panel',lo,hi,sill,head,.27,.085,color)
                closure['floor']=level
                closure['opening']=n
                closure['openingKind']=o['kind']
                closure['wallSide']=side
                # Deep surrounds make openings legible without fake facade windows.
                bezel=.16 if slug=='gh01' else .10
                for a,b in ((lo,lo+bezel),(hi-bezel,hi)):
                    detail('recessed jamb',a,b,sill,head,-.035,.34,mat['frame'])
                detail('lintel',lo,hi,head-.13,head,-.06,.39,mat['trim'])
                if o['kind']=='window' or o.get('motion')=='slide':
                    detail('projecting sill',lo-.12,hi+.12,sill-.105,sill+.075,-.20,.51,mat['trim'])
                    divisions=2 if o.get('motion')=='slide' or hi-lo<5 else 3
                    for k in range(1,divisions):
                        x=lo+(hi-lo)*k/divisions
                        detail('vertical muntin',x-.044,x+.044,sill,head,.21,.14,mat['frame'])
                    if slug=='gh01':
                        h=sill+(head-sill)*.60
                        detail('horizontal muntin',lo,hi,h-.044,h+.044,.21,.14,mat['frame'])
                elif o['kind']=='garage':
                    for k in range(1,5):
                        h=sill+(head-sill)*k/5
                        detail('sectional joint',lo+.11,hi-.11,h-.026,h+.026,.23,.055,mat['frame'])
                else:
                    detail('pull',hi-.53,hi-.46,sill+2.75,sill+4.05,.17,.13,mat['trim'])
                prev=hi
            line('solid',prev,e,z,top)
        assert len(used)==len(apertures),(slug,level,used)
    for i,f in enumerate(plan['floors']):
        for index,slab in enumerate(f['slabs']):
            x,y,X,Y=slab['box']
            o=box(f'Plan slab {i:02} {slab["use"]} {index:02}',x,y,f['z']-.27,X,Y,f['z'],mat['slab'])
            o['floor']=i
            o['areaUse']=slab['use']
        walls(i,f)
        for j,(x,y,X,Y) in enumerate(f['porches']):
            # Patio slab is outdoor, physically separate from the conditioned floor geometry.
            top=f['z']-.04
            if slug=='gh01' and i==0 and j==0:
                for k in range(3):
                    width=(Y-y)/3
                    h=-.57+k*.19
                    box(f'Recessed pedestrian landing tread {k}',x,y+k*width,h-.21,X,y+(k+1)*width,h,mat['slab'])
            else:
                box(f'Outdoor landing {i:02} {j:02}',x,y,top-.32,X,Y,top,mat['slab'])

    if slug=='gh01':
        make_gable('West two-storey limestone gable',0,0,28,54,20.56,33.06,mat['wall'],mat['roof'],mat['metal'],True)
        # The right garage peak is tall but has no upper slab or upper windows.
        make_gable('East single-level garage gable',54.6,-16.2,80.6,38,10.54,27.12,mat['wall'],mat['roof'],mat['metal'],True)
        make_gable('Set-back two-storey connector',28,16.5,54.6,43.8,20.54,26.75,mat['wall'],mat['roof'],mat['metal'])
        for k,(y,Y) in enumerate(((11.3,16.5),(43.8,48))):
            box(f'Lower connector metal roof {k}',27.95,y-.13,10.53,54.65,Y+.14,10.79,mat['metal'])
        box('Low link rear scupper drop',54.58,47.86,.10,54.75,48.05,10.69,mat['metal'])
        # Small lintel hood at the separate pedestrian recess, below the upper window.
        box('Entry bronze drip cap',21.41,-.23,9.03,26.79,3.62,9.22,mat['metal'])
    else:
        box('Terrace continuous concrete nose',-.085,.07,11.36,29.31,8.48,11.67,mat['trim'])
        box('Terrace canopy structure',-.09,.08,22.29,29.29,8.48,23.29,mat['trim'])
        box('Closed flat roof deck',-.10,8.48,22.48,29.30,38.43,23.27,mat['roof'])
        box('Cedar soffit',.18,.31,22.16,29.02,8.46,22.30,mat['timber'])
        for a,A in ((0,1.55),(27.62,29.20)):
            box('Deep concrete terrace cheek',a,.12,11.69,A,8.48,22.31,mat['trim'])
        for k in range(5):
            x=4.0+5.25*k
            box('Recessed terrace light housing',x,2.37,22.13,x+.27,2.65,22.20,mat['frame'])
            box('Terrace recessed lamp',x+.045,2.42,22.125,x+.225,2.60,22.14,mat['warm'])
        for k in range(29):
            x=1.68+k*.92
            if x<27.54: box('Terrace iron baluster',x,.21,11.68,x+.055,.26,15.13,mat['frame'])
        box('Terrace steel guard top',1.58,.18,15.08,27.64,.29,15.22,mat['frame'])
        box('Continuous terrace trench drain',1.71,8.20,11.66,27.54,8.28,11.70,mat['metal'])
        for i,(a,b,A,B) in enumerate(((0,.13,29.20,.52),(0,38.0,29.20,38.38),(.00,.52,.39,38.0),(28.81,.52,29.20,38.0))):
            box(f'Parapet section {i}',a,b,23.24,A,B,25.03,mat['trim'])
            box(f'Folded parapet coping {i}',a-.075,b-.075,25.02,A+.075,B+.075,25.16,mat['metal'])
        box('Rear rainwater leader',28.79,38.29,.30,28.97,38.48,23.54,mat['metal'])
        box('Entry concrete stoop edge',1.04,-.04,-.42,4.87,.17,-.095,mat['trim'])

    bpy.context.view_layer.update()
    scene=bpy.context.scene
    scene['coordinatedPlanFingerprint']=plan['planFingerprint']
    scene['stories']=len(plan['floors'])
    scene['conditionedSf']=round(sum(f['conditionedSf'] for f in plan['floors']),2)
    scene['garageSf']=round(sum(f['garageSf'] for f in plan['floors']),2)
    bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v7.glb'),export_format='GLB',export_extras=True,export_texcoords=True,export_normals=True)
    print(f'{slug} two floors and {scene["conditionedSf"]} conditioned SF')

for slug, payload in json.loads(schedules.read_text()).items():
    build(slug,payload)
