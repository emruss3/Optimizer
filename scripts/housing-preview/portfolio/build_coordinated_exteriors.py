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

def warwick_garage_roof(spec, mat):
    x,y,X,Y = spec['box']
    e,r = spec['eave'],spec['ridge']
    mid=(y+Y)/2
    d = spec['dormer']
    a,b=d['span']
    front,back,head,sill=(d[k] for k in ('front','back','head','sill'))
    light=spec['courtLight']
    lo,hi=light['span']
    def slope(v):
        return e+(r-e)*(1-abs(v-mid)/(Y-mid))
    def strip(name,l,L,f,F,h0,h1,material):
        p=[(l,f,h0),(L,f,h0),(L,F,h1),(l,F,h1)]
        return mesh(name,p+[(a,b,z+.19) for a,b,z in p],FACES,material)
    def gable_slice(name,f,F,low=0,high=None):
        z,Z=slope(f),slope(F)
        if high is not None: z=Z=high
        return mesh(name,[(l,v,h) for l in (x,x+.52) for v,h in ((f,low),(F,low),(F,Z),(f,z))],
                    FACES,mat['wall'])
    # Split the real west gable into masonry and an attic light. The glass is
    # in a physical hole, not stuck on top of a solid triangular facade.
    gable_slice('Warwick court gable fore rake',y+.001,lo,e-.04)
    gable_slice('Warwick court gable aft rake',hi,Y-.001,e-.04)
    gable_slice('Warwick court gable attic light sill',lo,hi,e-.04,light['sill'])
    gable_slice('Warwick court gable attic light lintel',lo,mid,light['head'])
    gable_slice('Warwick court gable attic light lintel return',mid,hi,light['head'])
    box('Warwick court attic window glazing',x+.23,lo,light['sill'],x+.31,hi,light['head'],mat['glass'])
    for q in (lo,(lo+hi)/2,hi):
        box('Warwick court attic window bronze stile',x-.03,q-.045,light['sill'],x+.24,q+.045,light['head'],mat['frame'])
    for h in (light['sill'],light['head']):
        box('Warwick court attic window bronze rail',x-.03,lo,h-.05,x+.24,hi,h+.05,mat['frame'])
    mesh('Warwick east garage blank attic end',
         [(q,v,z) for q in (X-.48,X) for v,z in ((y,e-.05),(mid,r),(Y,e-.05))],
         [(0,2,1),(3,4,5),(0,1,4,3),(1,2,5,4),(2,0,3,5)],mat['wall'])
    # The dormer actually interrupts the front roof. Its sloped head, side
    # cheeks and glass close a single volume above the unconditioned garage.
    strip('Warwick garage rear pitch',x-.55,X+.55,mid,Y+.5,r,e-.55,mat['roof'])
    for name,l,L,f,F in (
        ('left',x-.55,a,y-.52,mid),('right',b,X+.55,y-.52,mid),
        ('sill',a,b,y-.52,front),('ridge',a,b,back,mid)):
        strip('Warwick garage front pitch '+name,l,L,f,F,slope(f),slope(F),mat['roof'])
    top_back=slope(back)+.055
    strip('Warwick shed dormer standing seam cap',a-.25,b+.25,front-.32,back,head+.49,top_back,mat['roof'])
    for q,travel in ((a,.26),(b,-.26)):
        pts=[(q,front,slope(front)),(q,back,slope(back)),(q,back,top_back),(q,front,head+.50)]
        mesh('Warwick dormer tapered cheek',pts+[(u+travel,v,z) for u,v,z in pts],FACES,mat['trim'])
    box('Warwick dormer lower apron',a,front,slope(front)-.08,b,front+.38,sill,mat['trim'])
    box('Warwick dormer head fascia',a-.12,front-.03,head,b+.12,front+.38,head+.50,mat['trim'])
    box('Warwick dormer wide attic glazing',a+.26,front+.28,sill,b-.26,front+.35,head,mat['glass'])
    for k in range(7):
        q=a+.22+(b-a-.44)*k/6
        box('Warwick dormer divided black frame',q-.065,front-.06,sill,q+.065,front+.29,head,mat['frame'])
    for h in (sill,sill+(head-sill)*.61,head):
        box('Warwick dormer continuous horizontal rail',a+.15,front-.075,h-.06,b-.15,front+.29,h+.06,mat['frame'])
    for f in (y,Y):
        box('Warwick garage eave masonry band',x,f-.015,10.58,X,f+.33,e,mat['wall'])
        g=f-.49 if f==y else f+.38
        box('Warwick garage folded gutter',x-.47,g,e-.58,X+.47,g+.14,e-.39,mat['metal'])
        box('Warwick garage connected leader',X+.36,g,.14,X+.49,g+.14,e-.39,mat['metal'])
    for q in (x,X-.42):
        box('Warwick end eave masonry band',q,y,10.58,q+.42,Y,e,mat['wall'])
    box('Warwick unfinished roof deck',x+.44,y+.35,11.92,X-.40,Y-.34,12.16,mat['slab'])
    make_gable('Low rear living wing',x,Y,X,38,10.56,18.6,mat['wall'],mat['roof'],mat['metal'])


def warwick_front_trim(mat):
    for label,lo,hi,y,bottom,top in (
        ('West guest bay',6.1,13.6,0,2.55,8.55),
        ('Garage street window',63.7,72.1,-16.2,2.55,8.45),
    ):
        for x,X in ((lo-.49,lo-.07),(hi+.07,hi+.49)):
            box(label+' projecting limestone jamb',x,y-.39,bottom-.20,X,y+.08,top,mat['trim'])
        box(label+' deep limestone cornice',lo-.65,y-.51,top,hi+.65,y+.15,top+.39,mat['trim'])
        box(label+' slate hood drip',lo-.73,y-.62,top+.38,hi+.73,y+.14,top+.51,mat['metal'])
    for x,X in ((21.52,21.91),(26.24,26.65)):
        box('Recessed entrance limestone pilaster',x,5.29,.04,X,5.71,8.90,mat['trim'])
    box('Recessed entrance limestone head',21.50,5.21,8.67,26.67,5.71,9.10,mat['trim'])


def materials(slug):
    get=bpy.data.materials.__getitem__
    if slug=='gh01':
        return dict(wall=get('Regional ashlar • varied courses and relief'), trim=get('Tudor unpolished pale limestone'),
          roof=get('roof'), frame=get('darkbronze'), glass=get('Glazing • varied sky/interior return'),
          entry=get('oak'), garage=get('Court door painted bronze'), slab=get('Garage and landing honed concrete'),
          metal=get('Folded rainwater metal • Graphite'), timber=get('oak'), warm=get('cream'))
    if slug=='mj01':
        return dict(wall=get('Warm sand wire-cut brick'), trim=get('Cream coursed limestone'),
          roof=get('Weathered charcoal architectural shingles'), frame=get('Ivory painted trim'),
          glass=get('Clear reflective glazing with mixed sky and interior'),
          entry=get('Honey walnut front door'), garage=get('Ivory carriage garage paint'),
          slab=get('Dogwood broom finish concrete'), metal=get('Dogwood satin charcoal coated aluminum'),
          timber=get('Warm flax vertical gable board'), warm=get('Oil-rubbed bronze fixtures'))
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
                pocket=.33 if slug=='mj01' and int(plan['revision'])>=8 and o['kind']=='window' else .27
                closure=detail('panel',lo,hi,sill,head,pocket,.085,color)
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
                    if slug=='gh01' or (slug=='mj01' and int(plan['revision'])>=8 and o['kind']=='window'):
                        h=sill+(head-sill)*.60
                        detail('horizontal muntin',lo,hi,h-.055,h+.055,.21,.19,mat['frame'])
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
        if 'garageRoof' in plan:
            warwick_garage_roof(plan['garageRoof'],mat)
            warwick_front_trim(mat)
        else:
            make_gable('East single-level garage gable',54.6,-16.2,80.6,38,10.54,27.12,mat['wall'],mat['roof'],mat['metal'],True)
        make_gable('Set-back two-storey connector',28,16.5,54.6,43.8,20.54,26.75,mat['wall'],mat['roof'],mat['metal'])
        for k,(y,Y) in enumerate(((11.3,16.5),(43.8,48))):
            box(f'Lower connector metal roof {k}',27.95,y-.13,10.53,54.65,Y+.14,10.79,mat['metal'])
        box('Low link rear scupper drop',54.58,47.86,.10,54.75,48.05,10.69,mat['metal'])
        # Small lintel hood at the separate pedestrian recess, below the upper window.
        box('Entry bronze drip cap',21.41,-.23,9.03,26.79,3.62,9.22,mat['metal'])
    elif slug=='mj01':
        make_gable('Prominent left bedroom gable',0,-2.7,13.2,38.64,20.52,29.73,mat['timber'],mat['roof'],mat['metal'],True)
        make_gable('Set-back entry gable',13.2,2,21.4,38.64,20.51,25.0,mat['trim'],mat['roof'],mat['metal'],True)
        make_gable('Garage-wing main gable',21.4,0,43.6,38.64,20.49,28.8,mat['wall'],mat['roof'],mat['metal'],True)
        # The study porch and recessed entrance stay two separate street bays.
        box('Study canopy',-.14,-4.0,9.01,13.15,.21,9.22,mat['roof'])
        box('Garage brow canopy',21.56,-1.05,9.15,43.46,.16,9.43,mat['roof'])
        box('Study porch gutter',-.14,-4.18,9.04,13.15,-4.0,9.31,mat['metal'])
        box('Study porch continuous rain lead',.37,-4.06,.13,.52,-3.90,9.14,mat['metal'])
        for i,(x,y) in enumerate(((.48,-3.95),(12.19,-3.95),(13.31,-2.05),(20.69,-2.05))):
            box(f'Limestone porch column {i}',x,y,.08,x+.53,y+.52,8.99,mat['trim'])
            box(f'Porch column base {i}',x-.11,y-.10,.05,x+.64,y+.60,.54,mat['trim'])
            box(f'Porch square cap {i}',x-.07,y-.07,8.71,x+.61,y+.60,9.12,mat['trim'])
        box('Recessed entry limestone canopy',13.07,-2.36,8.94,21.55,2.0,9.37,mat['trim'])
        for i,x in enumerate((14.3,20.05,22.0,42.74)):
            box(f'Wrought entry lantern {i}',x,-.2,6.05,x+.23,.10,7.12,mat['warm'])
        # Decorative front window shutters sit outside, never inside the glazed aperture.
        for index,lo,hi,y,z0,z1 in ((0,3.7,9.5,-2.7,12.95,18.71),(2,25.2,33.95,0,12.95,18.71)):
            box(f'Bronze plank shutter {index} left',lo-.96,y-.12,z0,lo-.17,y-.015,z1,mat['warm'])
            box(f'Bronze plank shutter {index} right',hi+.17,y-.12,z0,hi+.96,y-.015,z1,mat['warm'])
    elif plan['revision']=='8':
        # The terrace frame belongs to level two. The third-storey façade
        # physically steps back behind it instead of pretending to be parapet.
        box('Cantilevered concrete terrace nose',-.18,-.03,10.49,37.18,6.18,10.98,mat['trim'])
        box('Terrace frame spandrel',-.18,-.05,20.43,37.18,6.23,21.43,mat['trim'])
        box('Cedar soffit return',.83,.10,20.24,36.14,5.98,20.45,mat['timber'])
        for x,X in ((-.18,1),(36,37.18)):
            box('Recessed terrace mineral jamb',x,-.05,10.95,X,6.18,21.43,mat['trim'])
        for i in range(7):
            x=3.4+4.91*i
            box('Trimmed terrace downlight',x,1.70,20.197,x+.31,2.01,20.26,mat['frame'])
            box('Warm terrace diffuser',x+.047,1.748,20.190,x+.266,1.964,20.206,mat['warm'])
        for i in range(37):
            x=1.06+i*.955
            box('Wrought bronze terrace upright',x,.13,11,x+.075,.215,14.33,mat['frame'])
        box('Continuous bronze terrace handrail',1,.105,14.27,36,.24,14.43,mat['frame'])
        box('Continuous concealed terrace drain',1.025,5.77,10.94,35.975,5.87,10.99,mat['metal'])
        box('Terrace lateral drain into podium cheek',35.88,5.78,10.89,36.17,5.92,10.98,mat['metal'])
        box('Terrace rain leader',36.06,5.74,.19,36.20,5.90,10.95,mat['metal'])
        box('Setback lower roof over terrace frame',-.13,6.16,21.31,37.13,8.68,21.49,mat['roof'])
        box('Third-storey closed roof deck',-.12,8.63,31.72,37.12,52.16,32.13,mat['roof'])
        for i,(x,y,X,Y) in enumerate(((0,8.62,37,9.04),(0,51.60,37,52.10),(0,9.04,.39,51.60),(36.61,9.04,37,51.60))):
            box(f'Upper parapet wall {i}',x,y,31.78,X,Y,33.60,mat['trim'])
            box(f'Folded zinc coping {i}',x-.08,y-.075,33.55,X+.08,Y+.075,33.73,mat['metal'])
        box('Parapet rear roof scupper',36.55,51.62,31.94,37.06,52.26,32.15,mat['metal'])
        box('Continuous rear rain leader',36.73,52.02,.20,36.90,52.24,32.10,mat['metal'])
        box('Recessed entry timber ceiling',1.05,.07,9.55,6.95,2.97,9.72,mat['timber'])
        for x in (7.39,12.46):
            box('Street entry slim bronze fixture',x,-.16,5.33,x+.15,.03,7.11,mat['frame'])
            box('Street entry warm sconce diffuser',x+.034,-.17,5.53,x+.118,-.15,6.91,mat['warm'])
        # Extra garage canopy is a head detail, not a second opening.
        box('Mineral garage head drip',15.69,-.35,8.29,34.31,.37,8.55,mat['trim'])
        box('Garage apron threshold',15.87,-.31,-.075,34.13,.29,.09,mat['slab'])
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

    if slug=='mj01' and int(plan['revision'])>=8:
        # Depth is geometry: pale rakes, real truss timbers and jointed masonry
        # at the entry. Keep all trim exterior to the conditioned shell.
        def timber(name,a,b,depth=.16,width=.20,material=None):
            v=Vector(b)-Vector(a)
            side=Vector((-v.z,0,v.x)).normalized()*width/2 if (v.x or v.z) else Vector((width/2,0,0))
            n=Vector((0,depth/2,0))
            A,B=Vector(a),Vector(b)
            return mesh(name,[A-side-n,B-side-n,B+side-n,A+side-n,
                              A-side+n,B-side+n,B+side+n,A+side+n],FACES,material or mat['trim'])
        for label, x, X, y, eave, peak in (
            ('Study wing',0,13.2,-2.77,20.52,29.73),('Garage wing',21.4,43.6,-.07,20.49,28.8),
        ):
            mid=(x+X)/2
            timber(label+' shadowed left rake',(x-.44,y-.49,eave+.03),(mid,y-.49,peak+.04))
            timber(label+' shadowed right rake',(mid,y-.49,peak+.04),(X+.44,y-.49,eave+.03))
            z=eave+(peak-eave)*.47
            delta=(X-x)*.238
            timber(label+' gable truss left rafter',(mid-delta,y,z),(mid,y,peak-.51))
            timber(label+' gable truss right rafter',(mid,y,peak-.51),(mid+delta,y,z))
            timber(label+' gable truss tie',(mid-delta,y,z),(mid+delta,y,z),width=.24)
            timber(label+' gable truss kingpost',(mid,y,z),(mid,y,peak-.51),width=.25)
            for hand in (-1,1):
                timber(label+' gable truss diagonal',(mid+hand*delta*.35,y,z),
                       (mid+hand*delta*.52,y,z+(peak-z)*.31),width=.13)
        # Gabled front portico sits below the upper loft glazing. Its own
        # fascia, soffit, return and columns make the walk-up a separate bay.
        make_gable('Entry portico hood',13.12,-2.42,21.41,.98,9.35,12.25,
                   mat['trim'],mat['roof'],mat['metal'])
        for j,(x,X) in enumerate(((13.27,13.90),(20.71,21.34))):
            for k in range(12):
                zz=.38+k*.665
                reveal=.038 if k%2==0 else 0
                box(f'Entry portico coursed limestone {j} {k}',x-reveal,-2.155-reveal,zz,
                    X+reveal,-1.48,zz+.635,mat['trim'])
        box('Front portico gutter outlet',21.88,-2.46,9.21,22.05,-1.86,9.36,mat['metal'])
        box('Front portico connected rain leader',21.88,-2.00,.18,22.05,-1.85,9.34,mat['metal'])

    bpy.context.view_layer.update()
    scene=bpy.context.scene
    scene['coordinatedPlanFingerprint']=plan['planFingerprint']
    if 'garageRoof' in plan:
        scene['driveCourtFt']=list(plan['garageRoof']['approach']['court'])
        scene['driveCenterFt']=plan['garageRoof']['approach']['driveCenter']
        scene['driveWidthFt']=plan['garageRoof']['approach']['driveWidth']
    scene['stories']=len(plan['floors'])
    scene['conditionedSf']=round(sum(f['conditionedSf'] for f in plan['floors']),2)
    scene['garageSf']=round(sum(f['garageSf'] for f in plan['floors']),2)
    bpy.ops.export_scene.gltf(filepath=str(root/f'{slug}-v{plan["revision"]}.glb'),export_format='GLB',export_extras=True,export_texcoords=True,export_normals=True)
    print(f'{slug} {len(plan["floors"])} floors and {scene["conditionedSf"]} conditioned SF')

for slug, payload in json.loads(schedules.read_text()).items():
    build(slug,payload)
