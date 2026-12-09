"""Build a single source-trace BIM scene and render it without a base mesh."""
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from roof_seams import patch, exposed_intervals, crossing, interp, exposed_faces, visible_join, watertight_skin, eval_plane
from elevations import make_elevations
from facade_math import segmental_arch
from wall_join import miter_slopes
sys.path.insert(0,str(HERE.parent/'gladeview-source'))
from bim_ifc import write_scene
from verify_ifc import check

FT=.3048
out,width,samples,render=sys.argv[sys.argv.index('--')+1:]
out=Path(out)
j=json.loads((out/'geometry.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name,rgb,rough=.6,trans=0,grain=None):
    m=bpy.data.materials.new(name)
    col=tuple((a/255)**2.2 for a in rgb)
    m.diffuse_color=(*col,1)
    m.use_nodes=True
    nt=m.node_tree
    shader=nt.nodes.get('Principled BSDF')
    for k,v in {'Base Color':(*col,1),'Roughness':rough,'Transmission Weight':trans}.items():
        shader.inputs[k].default_value=v
    if grain:
        coord=nt.nodes.new('ShaderNodeTexCoord')
        if grain=='shingle':
            noise=nt.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=44
            nt.links.new(coord.outputs['Object'], noise.inputs['Vector'])
            height=noise.outputs['Fac']
        elif grain=='turf':
            noise=nt.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=21
            nt.links.new(coord.outputs['Object'],noise.inputs['Vector'])
            ramp=nt.nodes.new('ShaderNodeValToRGB')
            for n,c in zip(ramp.color_ramp.elements, (.49,1.35)):
                n.color=(*(min(a*c,1) for a in col),1)
            nt.links.new(noise.outputs['Fac'],ramp.inputs['Fac'])
            nt.links.new(ramp.outputs['Color'],shader.inputs['Base Color'])
            height=noise.outputs['Fac']
        elif grain in ('brick','stone-block'):
            sep=nt.nodes.new('ShaderNodeSeparateXYZ')
            combine=nt.nodes.new('ShaderNodeCombineXYZ')
            nt.links.new(coord.outputs['Object'],sep.inputs['Vector'])
            nt.links.new(sep.outputs['X'],combine.inputs['X'])
            nt.links.new(sep.outputs['Z'],combine.inputs['Y'])
            tex=nt.nodes.new('ShaderNodeTexBrick')
            tex.inputs['Color1'].default_value=(*col,1)
            tex.inputs['Color2'].default_value=(*(a*.65 for a in col),1)
            tex.inputs['Mortar'].default_value=(.36,.32,.26,1) if grain=='stone-block' else (.43,.37,.30,1)
            tex.inputs['Mortar Size'].default_value=.0075
            tex.inputs['Scale'].default_value=1.9 if grain=='stone-block' else 3.2
            tex.inputs['Brick Width'].default_value=.81 if grain=='stone-block' else .63
            tex.inputs['Row Height'].default_value=.198 if grain=='stone-block' else .195
            nt.links.new(combine.outputs['Vector'],tex.inputs['Vector'])
            nt.links.new(tex.outputs['Color'],shader.inputs['Base Color'])
            height=tex.outputs['Fac']
        else:
            tex=nt.nodes.new('ShaderNodeTexWave');tex.bands_direction='X' if grain=='vertical' else 'Z'
            tex.wave_profile='SAW';tex.inputs['Scale'].default_value=3.5
            nt.links.new(coord.outputs['Object'],tex.inputs['Vector'])
            height=tex.outputs['Fac']
        bump=nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value=.24
        bump.inputs['Distance'].default_value=.017 if grain in ('brick','stone-block') else .008
        nt.links.new(height,bump.inputs['Height'])
        nt.links.new(bump.outputs['Normal'],shader.inputs['Normal'])
    return m

c=j['materials']; mats={}
for k,color,rough,tr,grain in [
    ('siding',c['siding'],.66,0,'lap'),('trim',c['trim'],.49,0,None),('roof',c['roof'],.94,0,'shingle'),
    ('brick',c['brick'],.8,0,'brick'),('shutter',c['shutter'],.57,0,None),
    ('glass',(215,219,211),.032,.991,None),('valley',(72,67,61),.48,0,None),('windowInterior',(51,46,39),.86,0,None),('windowLinen',(102,90,74),.81,0,None),('inside',(88,78,63),.8,0,None),
    ('door',(39,38,34),.46,0,None),('walk',(163,151,130),.9,0,'shingle'),
    ('lawn',(81,108,50),.96,0,'turf'),('leaf',(55,81,29),.82,0,None)]:
    mats[k]=material(k,color,rough,tr,grain)
glass_bs=mats['glass'].node_tree.nodes.get('Principled BSDF')
glass_bs.inputs['Coat Weight'].default_value=.0
glass_bs.inputs['Specular IOR Level'].default_value=.26
if j.get('woodlandPresentation'):
    # Use clear optical transmission for the modeled glass. The very small
    # backlit gray fractions in the hero come from the room return, not tint.
    tb=mats['windowInterior'].node_tree.nodes.get('Principled BSDF')
    tb.inputs['Base Color'].default_value=(.011,.012,.01,1.)
    tb.inputs['Specular IOR Level'].default_value=.06
if j.get('windowBay'):
    mats['bay']=material('bay',j['windowBay']['cladding'],.58,grain='vertical')
if j.get('entryPortal'):
    mats['stone']=material('stone',j['materials'].get('stone',j['entryPortal']['stone']),.84,grain='stone-block')

BOX=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
def mesh(name, vertices, faces, mat):
    data=bpy.data.meshes.new(name)
    data.from_pydata([tuple(v*FT for v in pt) for pt in vertices],[],faces)
    data.update()
    ob=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mats[mat])
    return ob

def box(name,mat,x,X,y,Y,z,Z):
    if X-x<.00001 or Y-y<.00001 or Z-z<.00001: return None
    return mesh(name,[(a,b,h) for h in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],BOX,mat)

def slab(name,mat,ring,z,Z):
    xy=[Vector((x,y,0)) for x,y in ring]
    ts=[[v if isinstance(v,int) else xy.index(v) for v in tri] for tri in tessellate_polygon([xy])]
    n=len(ring)
    mesh(name,[(x,y,h) for h in (z,Z) for x,y in ring],
         [tuple(t[::-1]) for t in ts]+[tuple(k+n for k in t) for t in ts]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],mat)

for story,level in enumerate(j['levels']):
    z=level['baseFt']
    slab(f'L{story}:slab','walk',level['outlineFt'],z-j['slabFt'],z)
    for i,(a,b) in enumerate(j['partitions'][story]):
        x,X=sorted((a[0],b[0]));y,Y=sorted((a[1],b[1]))
        box(f'L{story}-partition-{i}','inside',x-.13,X+.13,y-.13,Y+.13,z,level['wallTopFt'])

for w in j['elevations']:
    k,i=w['story'],w['wall']; L=w['lengthFt']; a,b=w['a'],w['b']
    ux,uy=(b[0]-a[0])/L,(b[1]-a[1])/L
    ring=j['levels'][k]['outlineFt']
    sign=1 if sum(x*Y-y*X for (x,y),(X,Y) in zip(ring,ring[1:]+ring[:1]))>0 else -1
    nx,ny=sign*uy,-sign*ux
    z,Z=w['bottomFt'],w['topFt']
    m0,m1=miter_slopes(ring,i)
    def put(name,mat,s,t,d,D,u,U):
        if t-s<.00001 or U-u<.00001: return None
        def end(q,depth):
            if not j.get('miterWallCorners') or not name.startswith(f'L{k}:wall:{i}:'):
                return q
            return q+depth*(m0 if abs(q)<1e-6 else m1 if abs(q-L)<1e-6 else 0)
        return mesh(name,[(a[0]+ux*end(l,n)+nx*n,a[1]+uy*end(l,n)+ny*n,h)
                           for h in (u,U) for l,n in ((s,d),(t,d),(t,D),(s,D))],BOX if sign<0 else [f[::-1] for f in BOX],mat)
    label=f'L{k}:wall:{i}'
    band=next(((m,h,H) for f,q,m,h,H in j.get('frontMaterialBands',[]) if (f,q)==(k,i)),None)
    zones=[(max(0,a),min(L,b),mat) for story,wall,a,b,mat in j.get('facadeFinishZones',[])
           if (story,wall)==(k,i)]
    def shell(n,s,t,U,V):
        if t-s<.00001:
            return
        cuts=sorted({s,t,*(x for lo,hi,_ in zones for x in (lo,hi) if s<x<t)})
        for a,b in zip(cuts,cuts[1:]):
            mid=(a+b)/2
            finish=next((mat for lo,hi,mat in zones if lo<=mid<=hi),None)
            if finish:
                put(n,finish,a,b,-j['wallFt'],0,U,V)
            elif band:
                mat,lo,hi=band
                put(n,'siding',a,b,-j['wallFt'],0,U,min(V,lo))
                put(n,mat,a,b,-j['wallFt'],0,max(U,lo),min(V,hi))
                put(n,'siding',a,b,-j['wallFt'],0,max(U,hi),V)
            else:
                put(n,'siding',a,b,-j['wallFt'],0,U,V)
    s=0
    for op in w['openings']+[None]:
        t=op['offsetFt'] if op else L
        shell(label+':solid',s,t,z,Z)
        if not op: break
        s,e=t,t+op['widthFt']; h=z+op['sillFt']; H=h+op['heightFt']
        shell(label+':sillwall',s,e,z,h)
        shell(label+':headwall',s,e,H,Z)
        oid=op['id']
        style=op['style']; window=op['kind']=='window'
        trim='door' if style in ('entry','glazed') else 'trim'
        bay=j.get('windowBay') if style=='bay' else None
        reveal=bay['frameProjectionFt'] if bay else 0
        for S,T,U,V in ((s-.07,s+.11,h-.07,H+.09),(e-.11,e+.07,h-.07,H+.09),
                         (s,e,H-.11,H+.10),(s,e,h-.12,h+.10)):
            put(oid+':casing',trim,S,T,-.16+reveal,.12+reveal,U,V)
        if style in ('garage','garage-stack'):
            for row in range(4):
                g=(H-h)/4
                put(oid+':section','trim',s+.12,e-.12,-.34,-.23,h+row*g+.018,h+(row+1)*g-.018)
                if style=='garage-stack':
                    put(oid+':lite:garage','inside',e-3.51,e-.44,-.232,-.175,h+row*g+.22,h+(row+1)*g-.21)
        elif window or style in ('entry','glazed'):
            hh=h+.16 if window else h+.46
            if window:
                # Build a deep, warm recess and irregular curtain widths behind
                # the actual clear panes instead of a shallow gray backing.
                put(oid+':interior shadow','windowInterior',s+.09,e-.09,-1.94,-1.85,h+.03,H-.04)
                if j.get('woodlandPresentation') and style in ('front','shutters'):
                    for side,base in ((1,s+.11),(-1,e-.16)):
                        for wave in range(5):
                            t=base+side*wave*.075
                            put(oid+':linen edge','windowLinen',t-.038,t+.038,-1.47-wave*.012,
                                -1.40+wave*.01,h+.13,H-.13)
                for A,B in ((s+.075,s+.125),(e-.125,e-.075)):
                    put(oid+':jamb return',trim,A,B,-.32,.06+reveal,h+.08,H-.11)
            if not window:
                put(oid+':kick','door',s+.12,e-.12,-.26,-.12,h+.01,hh)
            for col in range(op['cols']):
                dx=(e-s-.25)/op['cols']
                for row in range(op['rows']):
                    dz=(H-.14-hh)/op['rows']
                    S=s+.125+dx*col; U=hh+dz*row
                    put(oid+':lite:'+str(col)+'-'+str(row),'glass',S+.025,S+dx-.025,-.24+reveal,-.223+reveal,U+.022,U+dz-.022)
                    put(oid+':muntin',trim,S-.022,S+.034,-.235+reveal,-.155+reveal,U,U+dz+.01)
                    put(oid+':muntin',trim,S,S+dx,-.235+reveal,-.155+reveal,U-.016,U+.032)
            if style=='entry':
                # Doors have their own slab, a narrow glazed sidelight on either side,
                # and a central shutter-independent leaf.
                tglass=hh+.33
                for U,V in ((h,tglass),(hh+(H-hh)*.37,hh+(H-hh)*.45)):
                    put(oid+':leaf rail','door',s+.19,e-.19,-.21,-.10,U,V)
                for S,T in ((s+.43,s+.56),(e-.56,e-.43)):
                    put(oid+':sidelines','door',S,T,-.225,-.12,h,H)
            if window:
                put(oid+':sill','trim',s-.16,e+.16,-.24+reveal,.22+reveal,h-.12,h+.018)
            if style=='shutters':
                sw=min(.88,(e-s)*.31)
                for A,B in ((max(0,s-sw-.26),s-.16),(e+.16,min(L,e+sw+.26))):
                    put(oid+':shutter','shutter',A,B,-.02,.145,h,H)
                    for row in range(21):
                        v=h+.06+row*(H-h-.15)/21
                        put(oid+':louver','shutter',A+.04,B-.04,.145,.18,v,v+.027)
        else:
            put(oid+':panel','door',s+.12,e-.12,-.28,-.14,h,H-.12)
            if style=='solid-lite':
                put(oid+':vertical door lite','glass',s+.46,e-.41,-.142,-.085,h+.65,H-.75)
        if bay:
            S,T=s-bay['sideFt'],e+bay['sideFt']
            depth=bay['depthFt']
            bot,cap=z+bay['baseAboveFloorFt'],H+bay['hoodAboveHeadFt']
            put(oid+':bay cheek','bay',S,s+.035,-.03,depth,bot,cap)
            put(oid+':bay cheek','bay',e-.035,T,-.03,depth,bot,cap)
            put(oid+':bay apron','bay',s+.035,e-.035,-.03,depth,bot,h-.075)
            put(oid+':bay head infill','bay',s+.035,e-.035,-.03,depth,H+.08,cap)
            # Profiled hood tapers away from the wall. All returns share the face.
            def xyz(t,n,h):
                return (a[0]+ux*t+nx*n,a[1]+uy*t+ny*n,h)
            spans=((S-.14,-.04,cap+.36),(T+.14,-.04,cap+.36),
                   (T+.14,depth+.17,cap),(S-.14,depth+.17,cap))
            pts=[xyz(t,n,h) for t,n,h in spans]
            mesh(oid+':bay metal hood',pts+[(x,y,z-.105) for x,y,z in pts],BOX,'roof')
            put(oid+':bay cornice','trim',S-.12,T+.12,depth,depth+.15,cap-.18,cap-.04)
            for st in (S,S+.20,T-.32,T-.12):
                put(oid+':vertical bay casing','trim',st,st+.12,depth,depth+.04,bot,cap-.1)
            put(oid+':bay skirt edge','trim',S-.05,T+.05,depth,depth+.10,bot-.1,bot+.05)
        if window and op['label'] in j.get('brickHeads',[]):
            # Segmental soldier course above the square, plan-controlled rough opening.
            ws=segmental_arch((s+e)/2,e-s+.26,H+.16,H+.39,pieces=19)
            for ii,((L0,z0),(L1,z1)) in enumerate(zip(ws,ws[1:])):
                ztop=.225
                inset=(L1-L0)*.036
                vs=[(q,d,Z) for d in (.024,.115) for q,Z in
                    ((L0+inset,z0),(L1-inset,z1),(L1-inset,z1+ztop),(L0+inset,z0+ztop))]
                mesh(oid+':brick soldier '+str(ii),[(a[0]+ux*q+nx*d,a[1]+uy*q+ny*d,Z) for q,d,Z in vs],
                     BOX,'brick' if 'loft' not in op['label'] else 'stone')
        header=j.get('windowHeaders',{}).get(op['label'])
        if window and header:
            S,T=s-.19,e+.19
            put(oid+':header lintel','trim',S,T,0,.23,H+.08,H+.18)
            for i in range(12):
                x1,x2=(S+(T-S)*k/12 for k in (i,i+1))
                def up(q):
                    t=(q-S)/(T-S)
                    return H+.19+header*(1-abs(2*t-1))
                verts=[(q,n,h) for n in (.02,.27) for q,h in
                       ((x1,up(x1)),(x2,up(x2)),(x2,up(x2)+.13),(x1,up(x1)+.13))]
                mesh(oid+':peaked header',[(a[0]+ux*q+nx*n,a[1]+uy*q+ny*n,h) for q,n,h in verts],BOX,'trim')
        s=e

def rail(name,mat,A,B,w,d):
    a=Vector(A); b=Vector(B); tr=b-a
    flat=Vector((-tr.y,tr.x,0))
    if flat.length<1e-6: flat=Vector((1,0,0))
    flat.normalize(); flat*=w/2
    dep=Vector((0,0,-d))
    corners=[a-flat,b-flat,b+flat,a+flat]
    mesh(name,[tuple(p) for p in corners]+[tuple(p+dep) for p in corners],BOX,mat)

roof_interfaces=[]
roof_patches=[]
roof_trim_queue=[]
roof_stories={a['name']:a['story'] for a in j['roofs']}
roof_stories['Porch roof']=0
plan_bearings={}
def roof_edge(name,i,a,b,bearing,wall_height):
    roof_trim_queue.append((name,i,a,b,bearing,wall_height))

def emit_roof_edge(name,i,a,b,bearing,wall_height):
    fascia=f'{name} fascia {i}'; soffit=f'{name} soffit {i}'; wall=f'{name} plumb bearing {i}'
    aa,bb=bearing
    rail(fascia,'trim',a,b,.11,.23)
    slabv=[tuple(v) for v in (Vector(a)-Vector((0,0,.22)),Vector(b)-Vector((0,0,.22)),Vector(bb)-Vector((0,0,.22)),Vector(aa)-Vector((0,0,.22)))]
    mesh(soffit,slabv+[(x,y,z-.075) for x,y,z in slabv],BOX,'trim')
    host=plan_bearings.get(name)
    if host:
        z=host['topFt']
        mesh(wall,[(aa[0],aa[1],aa[2]-.22),(bb[0],bb[1],bb[2]-.22),
                   (bb[0],bb[1],z),(aa[0],aa[1],z)],[(0,1,2,3)],'siding')
    elif wall_height:
        rail(wall,'siding',(aa[0],aa[1],aa[2]-.22),(bb[0],bb[1],bb[2]-.22),.17,wall_height)
    else:
        rail(wall,'trim',(aa[0],aa[1],aa[2]-.22),(bb[0],bb[1],bb[2]-.22),.17,.22)
    roof_interfaces.append(dict(run=f'{name} {i}',roof=name,fascia=fascia,soffit=soffit,wall=wall,edge=[a,b],bearing=[aa,bb],
                    planWall=[host['story'],host['wall']] if host else None,
                    wallTopFt=host['topFt'] if host else None))

def surface(name,points,faces):
    # Coherent plane patches with actual closed perimeter thickness, not two
    # unconnected sheets. Shared ridges have no doubled side face.
    perimeter={}
    for face in faces:
        roof_patches.append(patch(name,roof_stories[name],[points[i] for i in face]))
        a,b,c=(Vector(points[i]) for i in face[:3])
        normal=(b-a).cross(c-a).normalized()
        if not normal.length or any(abs((Vector(points[i])-a).dot(normal))>.001 for i in face[3:]):
            raise ValueError(f'Nonplanar roof patch: {name}')
        for i,k in zip(face,face[1:]+face[:1]):
            key=tuple(sorted((i,k)))
            if key in perimeter:
                if perimeter[key] != (k,i):
                    raise ValueError(f'Inconsistent roof face winding: {name}')
                del perimeter[key]
            else:
                perimeter[key]=(i,k)
    n=len(points)
    mesh(name,points+[(x,y,z-.12) for x,y,z in points],
         faces+[tuple(n+i for i in face[::-1]) for face in faces]
         +[(k,i,i+n,k+n) for i,k in perimeter.values()], 'roof')

for r in j['roofs']:
    x,X=r['x']; y,Y=r['y']; h,z=r['eave'],r['ridge']; m=(x+X)/2
    name=r['name']
    if r['kind']=='hip':
        l=min((X-x)*.38,(Y-y)*.39)
        p=[(x,y,h),(X,y,h),(X,Y,h),(x,Y,h),(m,y+l,z),(m,Y-l,z)]
        surface(name,p,[(0,1,4),(1,2,5,4),(2,3,5),(3,0,4,5)])
        for i,(dx,dy) in enumerate(((0,.65),(-.7,0),(0,-.65),(.7,0))):
            a,b=p[i],p[(i+1)%4]
            roof_edge(name,i,a,b,[(v[0]+dx,v[1]+dy,v[2]) for v in (a,b)],0)
    elif r['kind']=='offsetGable':
        step=r['step'];m=step['x'];dep=step['y'];lh=step['eave']
        # Upper left roof terminates behind a vertical stepped gable return.
        # The high roof and low wing share a ridge direction without sloping the wall.
        ps=[(x,dep,h),(m,dep,lh),(m,y,z),(X,y,h),(x,Y,h),(m,Y,z),(X,Y,h),(m,Y,lh)]
        surface(name,ps,[(0,1,7,4),(2,3,6,5)])
        closure=[(m,y,h-.08),(m,dep,h-.08),(m,dep,lh-.06),(m,Y,lh-.06),(m,Y,z-.12),(m,y,z-.12)]
        mesh(name+' vertical ridge return',closure,[(0,1,2,3,4,5)],'siding')
        runs=((0,1,0,.58),(2,3,0,.58),(4,0,.58,0),(3,6,-.58,0),
              (7,4,0,-.58),(6,5,0,-.58))
        for i,(s0,s1,dx,dy) in enumerate(runs):
            a,b=ps[s0],ps[s1]
            roof_edge(name,i,a,b,[(v[0]+dx,v[1]+dy,v[2]) for v in (a,b)],0)
        for i,(s0,s1) in enumerate(((0,1),(2,3),(7,4),(6,5))):
            a,b=ps[s0],ps[s1]
            face_y=a[1]+(.58 if i<2 else -.58)
            if abs(a[2]-h)<.001:
                verts=[(a[0],face_y,h-.12),(b[0],face_y,h-.12),(b[0],face_y,b[2]-.12)]
            else:
                verts=[(a[0],face_y,h-.12),(b[0],face_y,h-.12),(a[0],face_y,a[2]-.12)]
            mesh(name+f' plumb gable panel {i}',verts,[(0,1,2)],'siding')
    else:
        p=[(x,y,h),(m,y,z),(X,y,h),(x,Y,h),(m,Y,z),(X,Y,h)]
        surface(name,p,[(0,3,4,1),(1,4,5,2)])
        # Inset triangular face is constant in y. Soffit returns are built from the very same rake.
        if 'frontBearingWall' in r:
            host=next(w for w in j['elevations'] if (w['story'],w['wall'])==(r['story'],r['frontBearingWall']))
            assert abs(host['a'][1]-host['b'][1])<1e-6
            plan_bearings[name]=host
            lo,hi=sorted((host['a'][0],host['b'][0]))
            foot=lambda v:(max(lo,min(v[0],hi)),host['a'][1],v[2])
        else:
            foot=lambda v:(v[0],y+.84,v[2])
            inner=[(f[0],f[1],f[2]-.29) for f in map(foot,p[:3])]
            mesh(name+' gable wall',inner,[(0,1,2)],'siding')
        for i in (0,1):
            roof_edge(name,i,p[i],p[i+1],[foot(v) for v in p[i:i+2]],0)
        for face in (3,):
            rear=[(v[0],Y-.62,v[2]-.29) for v in p[face:face+3]]
            mesh(name+' rear gable wall',rear,[(2,1,0)],'siding')
        if r.get('truss'):
            D=y+.67; barZ=h+(z-h)*.38
            left=x+(m-x)*.39; right=X-(X-m)*.39
            if j.get('woodlandPresentation'):
                # Size the truss perpendicular to the member in elevation.
                # The XY rail helper makes a steep diagonal read as a knife edge.
                D=foot(p[1])[1]-.20
                def timber(tag,a,b,w=.25,depth=.23):
                    A,B=Vector(a),Vector(b)
                    v=B-A
                    n=Vector((-v.z,0,v.x)).normalized()*(w/2)
                    face=[A-n,B-n,B+n,A+n]
                    mesh(name+' gable '+tag,[tuple(v) for v in face]
                         +[(p.x,p.y+depth,p.z) for p in face],BOX,'trim')
                timber('truss tie',(left,D,barZ),(right,D,barZ),.33)
                timber('king post',(m,D,barZ),(m,D,z-.48),.34)
                for ac in (left,right):
                    side=.71 if ac<m else -.71
                    timber('diagonal brace',(m+side*.47,D,barZ+.06),
                           (ac+side*.32,D,barZ+(z-barZ)*.32),.30)
            else:
                rail(name+' gable truss tie','trim',(left,D,barZ),(right,D,barZ),.23,.17)
                rail(name+' gable truss king post','trim',(m,D,z-.42),(m,D,barZ),.23,.17)
                for ac,bc in ((left,m),(right,m)):
                    rail(name+' gable truss diagonal','trim',(ac,D,barZ),(bc,D,z-.52),.18,.13)
        if r.get('vent'):
            box(name+' attic vent','trim',m-.63,m+.63,y+.68,y+.85,z-3.32,z-1.16)
            for i in range(11):
                lo=z-3.17+i*.16
                box(name+' attic louvre','siding',m-.48,m+.48,y+.599,y+.685,lo,lo+.085)

p=j['porch']; x,X,y,Y,h,z=(p[k] for k in ('x0','x1','y0','y1','eave','ridge')); deck=p['deck']; A=p['stepX0']; B=p['stepX1']
q=[(x-.34,y-.32,h),(X+.34,y-.32,h),(X+.34,Y,z),(x-.34,Y,z)]
surface('Porch roof',q,[(0,1,2,3)])
roof_edge('Porch roof',0,q[0],q[1],[(x,y+.18,h),(X,y+.18,h)],0)
# Reduce hidden trim at overlaps while preserving the roof solids exported to IFC.
seams=[]
trim_audit=[]
built_valleys=[]
clipped=j.get('clipRoofEnvelope',False)
if clipped:
    exposed=exposed_faces(roof_patches)
    roofs={}
    for top,polys in zip(roof_patches,exposed):
        roofs.setdefault(top['roof'],[]).extend(polys)
    for name,polys in roofs.items():
        old=bpy.data.objects[name]
        bpy.data.objects.remove(old,do_unlink=True)
        v,f=watertight_skin(polys)
        mesh(name,v,f,'roof')
for k,a in enumerate(roof_patches):
    for b in roof_patches[k+1:]:
        if a['roof']==b['roof'] or a['story']!=b['story']:
            continue
        segment=crossing(a,b)
        if segment:
            seams.append({'roofs':[a['roof'],b['roof']],'crossingFt':segment})
            if not clipped:
                continue
            for c,d,norm,kind in visible_join(a,b,roof_patches):
                if kind!='valley':
                    continue
                f=f'{a["roof"]} metal valley {len(built_valleys)+1}'
                for sign,form in ((1,a['plane']),(-1,b['plane'])):
                    wing=.22*sign
                    def flank(p):
                        point=(p[0]+norm[0]*wing,p[1]+norm[1]*wing)
                        return (*point,eval_plane(form,point)+.012)
                    mesh(f+(' left' if sign==1 else ' right'),
                         [(c[0],c[1],c[2]+.009),(d[0],d[1],d[2]+.009),
                          flank(d),flank(c)],[(0,1,2,3)],'valley')
                built_valleys.append({'roofPair':[a['roof'],b['roof']],'lineFt':[c,d],
                                       'flashing':[f+' left',f+' right']})
for name,i,a,b,bearing,wall_height in roof_trim_queue:
    breaks=exposed_intervals(name,roof_stories[name],(a,b),roof_patches,min_clear=1e-6 if clipped else .14)
    span=(Vector(b)-Vector(a)).length
    trim_audit.append({'roof':name,'index':i,'lengthFt':span,
                       'exposedFt':span*sum(hi-lo for lo,hi in breaks)})
    for idx,(lo,hi) in enumerate(breaks):
        if (hi-lo)*span<.04:
            continue
        ends=[interp(a,b,t) for t in (lo,hi)]
        pad=[interp(*bearing,t) for t in (lo,hi)]
        name_part=i if len(breaks)==1 else f'{i}-{idx}'
        emit_roof_edge(name,name_part,*ends,pad,wall_height)
(out/'roof-coordination.json').write_text(json.dumps({
    'planeCrossings':seams,'runs':trim_audit,
    'builtValleys':built_valleys,'roofEnvelopeClipped':clipped,
    'status':'Roof skins clipped to exposed planes. Flashing only on two-sided draining valleys.' if clipped
             else 'Exposed trim clipped. Crossing segments are diagnostics.'
},indent=2)+'\n')

grade=j.get('gradeFt',-2.18)
if p.get('kind') == 'covered-entry':
    box('Recessed entry pad','walk',x,X,y,Y,grade,deck)
    for col in p.get('columns',[x+.39]):
        portal=j.get('entryPortal')
        if portal and portal['centerFt']-portal['widthFt']/2-.8<=col<=portal['centerFt']+portal['widthFt']/2+.8:
            continue
        box('Entry square pier','trim',col-.26,col+.26,y+.23,y+.77,deck,h-.22)
        box('Entry millwork','trim',col-.32,col+.32,y+.17,y+.83,h-.52,h-.19)
    if not j.get('driveway',{}).get('entryCurve'):
        box('Entry path','walk',A,B,min(-11,y-11),y+.05,grade-.05,grade+.025)
    if portal:=j.get('entryPortal'):
        center,W=portal['centerFt'],portal['widthFt']
        pier=portal['pierFt']
        L,R=center-W/2,center+W/2
        front,back=y-.18,y+portal['depthFt']
        spring,crown=portal['springFt'],portal['crownFt']
        box('Masonry entry left pier','stone',L-pier,L,front,back,deck,spring+.10)
        box('Masonry entry right pier','stone',R,R+pier,front,back,deck,spring+.10)
        pts=segmental_arch(center,W,spring,crown,pieces=19)
        for n,((x1,z1),(x2,z2)) in enumerate(zip(pts,pts[1:])):
            span_top=crown+.62
            patch=[(x1,front,z1),(x2,front,z2),(x2,front,span_top),(x1,front,span_top)]
            mesh(f'Masonry portal arch {n+1}',patch+[(x,back,z) for x,_,z in patch],[f[::-1] for f in BOX],'stone')
        for a,b in ((L-pier,L),(R,R+pier)):
            box('Masonry entry spandrel','stone',a,b,front,back,spring+.10,crown+.62)

else:
    box('Raised brick porch base','brick',x,X,y,Y,-2.18,deck-.12)
    box('Timber porch deck','walk',x,X,y,Y,deck-.12,deck)
    for i in range(8):
        box('Front brick stair tread','brick',A,B,y-4.8+.60*i,y+.045,-2.21,-2.08+(deck+2.08)*i/7)
    for C,D in ((x+.28,x+.44),(A-.15,A),(B,B+.15)):
        Zg=deck
        if C>0:
            rail('Stair railing','trim',(C,y-4.65,-.01),(C,y,2.68),.10,.12)
            for i in range(9):
                Yg=y-4.65+4.65*i/8
                zz=-2.11+1.93*i/8
                box('Stair rail baluster','trim',C,D,Yg-.045,Yg+.045,zz,zz+2.36)
    for dz,width1 in ((.25,.13),(.43,.10),(.57,.055)):
        box('Porch layered fascia','trim',x-.24,X+.24,y-.35,y-.35+width1,h-dz,h-dz+.095)
    for col in (x+.46,B+.34,14.89,X-.45):
        box('Porch square pier','trim',col-.30,col+.30,y+.25,y+.86,deck,h-.25)
        for zz in (deck,h-.74,h-.41):
            box('Pier millwork','trim',col-.38,col+.38,y+.18,y+.94,zz,zz+.22)
        for dx in (-.6,.6):
            rail('Porch bracket','trim',(col+dx,y+.53,h-.65),(col,y+.53,h-1.32),.135,.18)
    for lo,hi in ((B+.59,14.62),(15.17,X-.65)):
        for zz in (deck+.24,deck+2.43):
            box('Porch rail','trim',lo,hi,y+.31,y+.42,zz,zz+.115)
        for i in range(max(1,round((hi-lo)/.34))):
            a=lo+.27+i*.34
            if a+.07<hi:
                box('Porch baluster','trim',a,a+.071,y+.34,y+.41,deck+.34,deck+2.43)
st=j['stair']
verts=[]; faces=[]
for i in range(14):
    if st.get('axis')=='x':
        x,y=st['x']+i*st['runFt']/14,st['y']; X=x+st['runFt']/14; Y=y+st['widthFt']
    else:
        x,y=st['x'],st['y']+i*st['runFt']/14; X=x+st['widthFt']; Y=y+st['runFt']/14
    Z=j['levels'][1]['baseFt']*(i+1)/14
    n=len(verts); verts.extend([(a,b,h) for h in (Z-.29,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))]); faces.extend(tuple(n+k for k in f) for f in BOX)
mesh('shared-main-stair',verts,faces,'inside')
# Trim is attached to vertical corners, not formed by pulling wall faces.
for k,level in enumerate(j['levels']):
    f=[w for w in j['elevations'] if w['story']==k and abs(w['a'][1]-w['b'][1])<.001 and min(w['a'][1],w['b'][1])<2]
    if not f or j.get('miterWallCorners'): continue
    for w in f:
        for x,y in (w['a'],w['b']):
            box(f'L{k}-front-corner-casing','trim',x-.12,x+.12,y-.12,y+.13,level['baseFt'],level['wallTopFt']-.07)
if p.get('kind') != 'covered-entry':
    box('Approach walk','walk',A,B,-27,p['y0']-4.76,-2.25,-2.14)
if lane:=j.get('driveway'):
    if outline:=lane.get('entryCurve'):
        slab('Driveway approach','walk',outline,grade-.09,grade+.026)
    else:
        box('Driveway approach','walk',lane['x0'],lane['x1'],lane['y0'],lane['y1'],grade-.09,grade+.026)

# The lawn and landscaping are render context, not IFC quantities.
scene=bpy.context.scene
bpy.ops.export_scene.gltf(filepath=str(out/'model.glb'),export_format='GLB')
write_scene(out/'model.ifc', j, scene, roof_interfaces, project=j['project'])
make_elevations(scene,out)
ifc=check(out/'model.ifc',j,roof_interfaces)
(out/'roof-interfaces.json').write_text(json.dumps(roof_interfaces,indent=2)+'\n')
(out/'ifc-audit.json').write_text(json.dumps(ifc,indent=2)+'\n')
if int(render):
    box('Rendered ground','lawn',-90,100,-75,140,grade-.22,grade-.035)
    from collections import defaultdict
    from random import Random
    import lighting
    lighting.rng=Random(134)
    lighting.fx={}
    lighting.fields=defaultdict(lambda:([],[]))
    plants=((-.5,-3),(-2,1),(-3,5),(6,-4),(31,-8),(31,2),(34,7)) if p.get('kind')=='covered-entry' else (
        (-2,-10),(-3,-5),(-2,3),(8,-11),(13,-11),(17,-11),(20,-10),(24,-10),(27,-8),(30,-4),(33,5),(-3,9))
    wooded=j.get('woodlandPresentation',False)
    if wooded:
        plants=[(-.7,-3),(-.28,-6),(1.9,-8.25),(4.1,-8.45),(6.8,-8.28),
                (9.5,-8.37),(11.2,-8.49),(17.1,-9),(39.3,-1.5),(40.5,.2)]
        lighting.patch('dark mulch soil',(81,55,38),[((x*FT),(y*FT),grade*FT-.006)
            for x,y in ((-.8,-8.5),(12.5,-8.5),(12.5,-5.8),(-1.15,-5.9))])
    for x,y in plants:
        size=lighting.rng.uniform(.22,.43)
        lighting.leaves(x*FT,y*FT,grade*FT+size*.71,size,1100,.038)
    for x,y in ((-17,20),(-19,34),(40,32),(45,43),(-12,55),(42,69),(56,70)):
        xx=x*FT; yy=y*FT; zz=grade*FT
        height=lighting.rng.uniform(3.55,5.25)
        lighting.taper((xx,yy,zz),(xx+.21,yy+.12,zz+height),.13,.018)
        for i in range(5):
            dx=lighting.rng.uniform(-1.25,1.25); dy=lighting.rng.uniform(-1.10,1.20)
            high=height+lighting.rng.uniform(-.52,.47)
            lighting.taper((xx,yy,zz+height*.56),(xx+dx,yy+dy,zz+high),.055,.007)
            lighting.leaves(xx+dx,yy+dy,zz+high,1.18,1450,.078)
    if wooded:
        rng=lighting.rng
        trees=[(-19+i*6.5,rng.uniform(45,70),rng.uniform(8.5,13.8),rng.uniform(2.5,4.0)) for i in range(15)]
        trees.extend([(-5,11,11.8,3.8),(-13,27,13.6,4.8),(48,12,10.9,4.1),(57,26,13.4,4.5),(-6,39,11.4,3.3)])
        for xf,yf,H,R in trees:
            X,Y=xf*FT,yf*FT;Z=grade*FT
            lighting.taper((X,Y,Z),(X+.18,Y+.23,Z+H*.93),H*.014,.025)
            for i in range(10):
                a=i*2.399+rng.uniform(-.36,.36)
                z=H*(.39+i*.051)
                r=R*rng.uniform(.48,.85)*(1-i*.05)
                x,y=X+math.cos(a)*r,Y+math.sin(a)*r
                lighting.taper((X,Y,Z+z*.70),(x,y,Z+z),H*.004,.012)
                tone=[(43,77,33),(62,93,42),(76,104,46),(108,126,58)] if i%2 else [(48,78,37),(69,101,43),(86,109,41),(120,139,68)]
                lighting.leaves(x,y,Z+z,R*rng.uniform(.39,.55),1550,.072,palette=tone)
            lighting.leaves(X,Y,Z+H*.88,R*.40,2200,.064,palette=[(74,100,44),(111,133,67),(131,151,84)])
        # Short geometry near the camera adds a physical grazing edge to the lawn.
        for i in range(13000):
            x,y=rng.uniform(-9,52),rng.uniform(-39,-7.5)
            left=18.2+max(0,-y-19)*.34
            if x>=left and x<46:
                continue
            z=grade*FT-.007
            L=rng.uniform(.018,.057);q=rng.uniform(-.004,.004)
            xx,yy=x*FT,y*FT
            lighting.patch('mown blade',rng.choice([(64,100,29),(98,129,38),(147,155,61),(111,136,47)]),
                           [(xx-.003,yy,z),(xx+.003,yy,z),(xx+q,yy+.012,z+L)])
    lighting.finish_scene(scene,lighting.fields,rich=True)
    bpy.ops.object.light_add(type='SUN')
    sun=bpy.context.object;sun.data.energy=1.45;sun.data.angle=math.radians(16)
    if wooded:
        sun.data.energy=2.6;sun.data.angle=math.radians(3.6)
        sun.data.color=(1.,.965,.891)
        # Keep direct sunlight on exterior materials. Window-room backings
        # represent deep shade, not white surfaces directly under an outdoor sun.
        receivers=bpy.data.collections.new(' exterior and vegetation sun receivers')
        for ob in tuple(scene.objects):
            if ob.type=='MESH' and not any(q in ob.name for q in (':interior shadow',':linen edge', 'partition-')):
                receivers.objects.link(ob)
        sun.light_linking.receiver_collection=receivers
    sun.rotation_euler=Vector((-.48,.64,-.91) if wooded else (.25,.70,-.95)).to_track_quat('-Z','Y').to_euler()
    camera=j['camera']
    bpy.ops.object.camera_add(location=tuple(a*FT for a in camera['locationFt']))
    cam=bpy.context.object; cam.data.lens=camera['lensMm']
    direction=Vector(tuple(a*FT for a in camera['targetFt']))-cam.location
    cam.rotation_euler=direction.to_track_quat('-Z','Y').to_euler()
    scene.camera=cam
    scene.render.engine='CYCLES'; scene.cycles.samples=int(samples); scene.cycles.use_denoising=False; scene.cycles.adaptive_threshold=.035; scene.cycles.max_bounces=5
    scene.render.resolution_x=int(width);scene.render.resolution_y=round(int(width)*.77);scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='JPEG';scene.render.image_settings.quality=96
    scene.view_settings.view_transform='AgX'
    scene.render.filepath=str(out/'facade.jpg')
    bpy.ops.render.render(write_still=True)
    if wooded:
        cam.location=Vector((7.5,-61,5.55))*FT
        cam.rotation_euler=(Vector((18.5,1.8,12.6))*FT-cam.location).to_track_quat('-Z','Y').to_euler()
        cam.data.lens=39
        scene.cycles.samples=min(int(samples),29)
        scene.render.resolution_x=min(int(width),1000);scene.render.resolution_y=round(min(int(width),1000)*.77)
        scene.render.filepath=str(out/'facade-eye-height.jpg')
        bpy.ops.render.render(write_still=True)
