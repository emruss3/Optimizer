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
from facade_math import segmental_arch, rake_height
from interior import slab_mesh, ring_rect, signed_rect, wall_point, walls_pieces
from fitout import SURFACES, components, to_world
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
        if grain=='shingle' and j.get('detailedFinish'):
            pos=nt.nodes.new('ShaderNodeSeparateXYZ')
            norm=nt.nodes.new('ShaderNodeSeparateXYZ')
            nt.links.new(coord.outputs['Object'],pos.inputs[0])
            nt.links.new(nt.nodes.new('ShaderNodeNewGeometry').outputs['Normal'],norm.inputs[0])
            n=nt.nodes.new('ShaderNodeMath');n.operation='ABSOLUTE';nt.links.new(norm.outputs['X'],n.inputs[0])
            axis=nt.nodes.new('ShaderNodeMath');axis.operation='GREATER_THAN';axis.inputs[1].default_value=.08
            nt.links.new(n.outputs[0],axis.inputs[0])
            mix=nt.nodes.new('ShaderNodeMixRGB')
            nt.links.new(axis.outputs[0],mix.inputs[0])
            nt.links.new(pos.outputs['X'],mix.inputs[1]);nt.links.new(pos.outputs['Y'],mix.inputs[2])
            uv=nt.nodes.new('ShaderNodeCombineXYZ')
            nt.links.new(mix.outputs[0],uv.inputs['X']);nt.links.new(pos.outputs['Z'],uv.inputs['Y'])
            tex=nt.nodes.new('ShaderNodeTexBrick')
            tex.inputs['Scale'].default_value=1
            tex.inputs['Brick Width'].default_value=.31
            tex.inputs['Row Height'].default_value=.103
            tex.inputs['Mortar Size'].default_value=.0018
            tex.inputs['Color1'].default_value=(*(x*.79 for x in col),1)
            tex.inputs['Color2'].default_value=(*(x*1.19 for x in col),1)
            tex.inputs['Mortar'].default_value=(*(x*.53 for x in col),1)
            nt.links.new(uv.outputs[0],tex.inputs['Vector'])
            nt.links.new(tex.outputs['Color'],shader.inputs['Base Color'])
            height=tex.outputs['Fac']
        elif grain in ('shingle','concrete'):
            noise=nt.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=44
            nt.links.new(coord.outputs['Object'], noise.inputs['Vector'])
            height=noise.outputs['Fac']
            if grain=='concrete' and j.get('detailedFinish'):
                ramp=nt.nodes.new('ShaderNodeValToRGB')
                for el,k in zip(ramp.color_ramp.elements,(.72,1.21)):
                    el.color=(*(k*x for x in col),1)
                nt.links.new(height,ramp.inputs[0]);nt.links.new(ramp.outputs[0],shader.inputs['Base Color'])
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
            if j.get('masonryReturns'):
                axes=nt.nodes.new('ShaderNodeSeparateXYZ')
                nt.links.new(nt.nodes.new('ShaderNodeNewGeometry').outputs['Normal'],axes.inputs['Vector'])
                abs_x=nt.nodes.new('ShaderNodeMath'); abs_x.operation='ABSOLUTE'
                nt.links.new(axes.outputs['X'],abs_x.inputs[0])
                blend=nt.nodes.new('ShaderNodeMixRGB')
                nt.links.new(abs_x.outputs[0],blend.inputs[0])
                nt.links.new(sep.outputs['X'],blend.inputs[1])
                nt.links.new(sep.outputs['Y'],blend.inputs[2])
                nt.links.new(blend.outputs[0],combine.inputs['X'])
            else:
                nt.links.new(sep.outputs['X'],combine.inputs['X'])
            nt.links.new(sep.outputs['Z'],combine.inputs['Y'])
            tex=nt.nodes.new('ShaderNodeTexBrick')
            tex.inputs['Color1'].default_value=(*col,1)
            tex.inputs['Color2'].default_value=(*(a*.65 for a in col),1)
            tex.inputs['Mortar'].default_value=(.36,.32,.26,1) if grain=='stone-block' else (.43,.37,.30,1)
            if name=='paintedBrick':
                tex.inputs['Mortar'].default_value=(*(v*.83 for v in col),1)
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
    ('door',(39,38,34),.46,0,None),('walk',(163,151,130),.9,0,'concrete'),
    ('lawn',(81,108,50),.96,0,'turf'),('leaf',(55,81,29),.82,0,None)]:
    mats[k]=material(k,color,rough,tr,grain)
for k,grain in (('stucco','concrete'),('paintedBrick','brick'),('windowFrame',None),('accentBoard',None),('garagePanel','vertical'),('metalRoof',None)):
    if k in c:
        mats[k]=material(k,c[k],.59 if k not in ('stucco','paintedBrick') else .86,grain=grain)
if 'joinery' in c:
    mats['joinery']=material('joinery',c['joinery'],.4)
if 'oak' in c:
    mats['oak']=material('oak',c['oak'],.53,grain='vertical')
if j.get('garageFinish')=='raised-panels':
    mats['garagePanel']=material('garage panel',c.get('garagePanel',c['trim']),.58,grain='vertical')
glass_bs=mats['glass'].node_tree.nodes.get('Principled BSDF')
glass_bs.inputs['Coat Weight'].default_value=.0
glass_bs.inputs['Specular IOR Level'].default_value=.26
if j.get('detailedFinish'):
    glass_bs.inputs['Base Color'].default_value=(.96,.975,.963,1)
    glass_bs.inputs['Roughness'].default_value=.014
    glass_bs.inputs['Specular IOR Level'].default_value=.48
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
    if 'archTrim' in c:
        mats['archTrim']=material('archTrim',c['archTrim'],.61,grain='concrete')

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

detail=j.get('interior')
if detail:
    for key,hex_color in SURFACES.items():
        muted=key in ('quartz','tile','hearth')
        col=tuple(int(hex_color[i:i+2],16) for i in (1,3,5))
        mats[key]=material(key,col,.53 if muted else .34, .95 if key=='showerGlass' else 0)
    metal=mats['metal'].node_tree.nodes.get('Principled BSDF')
    metal.inputs['Metallic'].default_value=.82
    steel=mats['stainless'].node_tree.nodes.get('Principled BSDF')
    steel.inputs['Metallic'].default_value=.77
    steel.inputs['Roughness'].default_value=.33
    for key,col in {'drywall':(228,221,210),'paintedMillwork':(247,239,224),
                    'indoorOak':(202,166,125),'linenInterior':(206,201,189)}.items():
        mats[key]=material(key,col,.66)
# Structural slabs retain their plan extents and hosts. Use GLB-compatible
# finish colors in the model; the studio renderer adds the scale of the boards.
for story,level in enumerate(j['levels']):
    z=level['baseFt']
    slab_mat='indoorOak' if detail else j.get('slabEdgeFinish','walk')
    if detail and story==1:
        v,f=slab_mesh(level['outlineFt'],[detail['stairs']['upperVoidFt']],z-j['slabFt'],z)
        mesh(f'L{story}:slab',v,f,slab_mat)
    else:
        slab(f'L{story}:slab',slab_mat,level['outlineFt'],z-j['slabFt'],z)
    if detail:
        continue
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
        trim='door' if style in ('entry','glazed') else 'joinery' if window and 'joinery' in mats else 'trim'
        join=op.get('joinery',{})
        trim=join.get('finish',trim)
        bay=j.get('windowBay') if style=='bay' else None
        reveal=join.get('projectionFt',bay['frameProjectionFt'] if bay else 0)
        def wall_prism(name,mat,profile,near,far):
            pts=[(a[0]+ux*q+nx*n,a[1]+uy*q+ny*n,v) for n in (near,far) for q,v in profile]
            nn=len(profile); ring=tuple(range(nn))
            faces=[ring[::-1],tuple(i+nn for i in ring)]+[(v,(v+1)%nn,(v+1)%nn+nn,v+nn) for v in ring]
            return mesh(name,pts,faces if sign<0 else [f[::-1] for f in faces],mat)
        def applied_arch(tag,mat,S,T,spring,top,thickness,near,far):
            center=(S+T)/2
            arc=segmental_arch(center,T-S,spring,top,pieces=24)
            outer=segmental_arch(center,T-S+2*thickness,spring,top+thickness,pieces=24)
            for idx,((l,r),(L0,R0)) in enumerate(zip(zip(arc,arc[1:]),zip(outer,outer[1:]))):
                wall_prism(f'{tag}:{idx:02}',mat,[l,r,R0,L0],near,far)
        arch=op.get('archProfile')
        for S,T,U,V in ((s-.07,s+.11,h-.07,(h+arch[0][1]) if arch else H+.09),
                         (e-.11,e+.07,h-.07,(h+arch[-1][1]) if arch else H+.09),
                         (s,e,H-.11,H+.10),(s,e,h-.12,h+.10)):
            if arch and U>H-.15:
                continue
            put(oid+':casing',trim,S,T,-.16+reveal,.12+reveal,U,V)
        if arch:
            # Taper the lintel around the real arch, not a rectangular glazed door behind a decal.
            pts=[(x,h+v) for x,v in arch]
            for idx,((x0,z0),(x1,z1)) in enumerate(zip(pts,pts[1:])):
                if abs(H-z0)+abs(H-z1)<.00001: continue
                wall_prism(f'{label}:arch-shoulder:{oid}:{idx:02}',join.get('wallFinish',j.get('gableFinish','siding')),
                           [(x0,z0),(x1,z1),(x1,H+.00001),(x0,H+.00001)],-j['wallFt'],0)
            spring=h+arch[0][1]
            applied_arch(oid+':casing-arch',trim,s,e,spring,H,.105,-.20,.13)
            put(oid+':kick',trim,s+.10,e-.10,-.23,-.07,h,h+.51)
            put(oid+':leaf-stile',trim,s+.055,s+.19,-.22,-.06,h+.40,spring)
            put(oid+':leaf-stile',trim,e-.19,e-.055,-.22,-.06,h+.40,spring)
            glass=s+.19; ge=e-.19; gtop=H-.14
            garch=segmental_arch((glass+ge)/2,ge-glass,spring,gtop,pieces=24)
            applied_arch(oid+':leaf-arch',trim,glass,ge,spring,gtop,.085,-.235,-.08)
            wall_prism(oid+':door-head-glass','glass',[(glass,spring-.008),(ge,spring-.008)]+list(reversed(garch)),-.21,-.19)
            for col in range(op['cols']):
                dx=(ge-glass)/op['cols']
                for row in range(op['rows']):
                    dz=(spring-h-.51)/op['rows']; X0=glass+dx*col; Z0=h+.51+dz*row
                    put(oid+f':lite:{col}-{row}','glass',X0+.018,X0+dx-.018,-.21,-.19,Z0+.018,Z0+dz-.018)
                    put(oid+':muntin',trim,X0,X0+dx,-.20,-.11,Z0-.019,Z0+.019)
                    if col:
                        put(oid+':muntin',trim,X0-.024,X0+.024,-.20,-.10,h+.51,gtop)
            put(oid+':door-handle','archTrim' if 'archTrim' in mats else 'trim',ge-.09,ge-.02,-.13,-.02,h+2.92,h+3.38)
        elif 'liteLayout' in op:
            # Strong inter-sash mullions with a distinct fine grid in each sash.
            for idx,cols_rows in enumerate(op['sashes']):
                selected=[p for p in op['liteLayout'] if p[0]==idx]
                sl=s+min(q[3] for q in selected)-.023; sr=s+max(q[4] for q in selected)+.023
                for A in (sl,sr):
                    put(oid+f':sash-{idx}:stile',trim,A-.048,A+.048,-.22+reveal,.036+reveal,h+.045,H-.043)
                for V in (h+.105,H-.105):
                    put(oid+f':sash-{idx}:rail',trim,sl,sr,-.22+reveal,.036+reveal,V-.052,V+.052)
                for _,col,row,x0,x1,z0,z1 in selected:
                    put(oid+f':lite:{idx}-{col}-{row}','glass',s+x0,s+x1,-.159+reveal,-.145+reveal,h+z0,h+z1)
                    if col:
                        put(oid+f':sash-{idx}:bar',trim,s+x0-.045,s+x0,-.16+reveal,-.085+reveal,h+.105,H-.105)
                    if row:
                        put(oid+f':sash-{idx}:bar',trim,s+x0-.018,s+x1+.018,-.16+reveal,-.085+reveal,h+z0-.045,h+z0)
            put(oid+':sill',join.get('surroundFinish',trim),s-.17,e+.17,-.20+reveal,.26+reveal,h-.12,h+.018)
        elif style in ('garage','garage-stack'):
            for row in range(4):
                g=(H-h)/4
                panel='garagePanel' if 'garagePanel' in mats else 'oak' if 'oak' in mats else 'trim'
                put(oid+':section',panel,s+.12,e-.12,-.34,-.23,h+row*g+.018,h+(row+1)*g-.018)
                if j.get('garageFinish')=='raised-panels':
                    for col in range(4):
                        a0=s+.22+(e-s-.44)*col/4
                        a1=s+.22+(e-s-.44)*(col+1)/4
                        put(oid+':panel',panel,a0+.075,a1-.075,-.231,-.187,h+row*g+.22,h+(row+1)*g-.25)
                elif j.get('garageFinish')=='vertical-carriage':
                    for col in range(14):
                        a0=s+.14+(e-s-.28)*col/14
                        a1=s+.14+(e-s-.28)*(col+1)/14
                        put(oid+':board',panel,a0+.018,a1-.018,-.24,-.204,h+row*g+.018,h+(row+1)*g-.012)
                if style=='garage-stack':
                    put(oid+':lite:garage','inside',e-3.51,e-.44,-.232,-.175,h+row*g+.22,h+(row+1)*g-.21)
        elif window or style in ('entry','glazed'):
            hh=h+.16 if window else h+.46
            if window:
                # Build a deep, warm recess and irregular curtain widths behind
                # the actual clear panes instead of a shallow gray backing.
                if not detail:
                    put(oid+':interior shadow','windowInterior',s+.09,e-.09,-1.94,-1.85,h+.03,H-.04)
                if j.get('woodlandPresentation') and (not detail or op['label'] in j.get('curtainWindows',[])) and style in ('front','shutters'):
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
            if style=='shutters' and 'liteLayout' not in op:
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
        if join.get('surroundRiseFt'):
            f=join.get('surroundFinish',trim)
            lip=join.get('surroundWidthFt',.16)
            ss,tt=s-.065,e+.065; ztop=H+.10
            applied_arch(oid+':segmental-surround',f,ss,tt,ztop,ztop+join['surroundRiseFt'],lip,.04,.24)
            for U,V in ((ss-lip,ss),(tt,tt+lip)):
                put(oid+':surround-jamb',f,U,V,.04,.24,h-.055,ztop)
            put(oid+':keystone',f,(s+e)/2-.11,(s+e)/2+.11,.21,.29,ztop+join['surroundRiseFt']-.04,ztop+join['surroundRiseFt']+lip+.12)
        if style=='shutters' and 'liteLayout' in op:
            sw=min(.78,(e-s)*.37)
            for A,B in ((max(0,s-sw-.22),s-.15),(e+.15,min(L,e+sw+.22))):
                put(oid+':shutter','shutter',A,B,-.02,.105,h+.015,H-.017)
                for row in range(24):
                    v=h+.07+row*(H-h-.12)/24
                    put(oid+':louver','shutter',A+.044,B-.044,.106,.139,v,v+.021)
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

for panel in j.get('stackedWindowPanels',[]):
    # Continuous bay cladding across the slab edge with actual apertures cut out.
    left,right=panel['xFt']; low,high=panel['zFt']; y=panel['wallYFt']; dep=panel['projectionFt']
    holes=[]
    for wall in j['elevations']:
        if abs(wall['a'][1]-y)>.0001 or abs(wall['b'][1]-y)>.0001:
            continue
        a,b=wall['a'],wall['b']; direction=1 if b[0]>a[0] else -1
        for op in wall['openings']:
            if op['label'] not in panel['windows']: continue
            s,e=sorted((a[0]+direction*op['offsetFt'],a[0]+direction*(op['offsetFt']+op['widthFt'])))
            z=wall['bottomFt']+op['sillFt']
            holes.append((s,e,z,z+op['heightFt']))
    if len(holes)!=len(panel['windows']) or any(s<left or e>right or z<low or Z>high for s,e,z,Z in holes):
        raise ValueError('Stacked window panel is not registered with its openings')
    xgrid=sorted({left,right,*[v for h in holes for v in h[:2]]})
    zgrid=sorted({low,high,*[v for h in holes for v in h[2:]]})
    for a,b in zip(xgrid,xgrid[1:]):
        for c,d in zip(zgrid,zgrid[1:]):
            if any(s<(a+b)/2<e and z<(c+d)/2<Z for s,e,z,Z in holes): continue
            box('Facade stacked board field','accentBoard',a,b,y-dep,y+.018,c,d)
    box('Facade stacked board cap','accentBoard',left-.17,right+.17,y-dep-.13,y+.02,high-.07,high+.11)
    box('Facade stacked board lower sill','archTrim',left-.16,right+.16,y-dep-.18,y+.015,low-.13,low+.045)
    # The three recessed lower panels align to the three glazed bays above them.
    for a,b in [(a,b) for a,b,z,Z in holes if z>panel['insetZFt'][1]]:
        z,Z=panel['insetZFt']
        skin=y-dep
        box('Facade board recessed panel field','accentBoard',a+.09,b-.09,skin-.022,skin+.008,z+.10,Z-.10)
        for x,X,v,V in ((a,a+.09,z,Z),(b-.09,b,z,Z),(a,b,z,z+.09),(a,b,Z-.09,Z)):
            box('Facade board recessed panel bead','accentBoard',x,X,skin-.073,skin-.014,v,V)

for hood in j.get('projectingWindowHoods',[]):
    wall=next(w for w in j['elevations'] if any(o['label']==hood['window'] for o in w['openings']))
    op=next(o for o in wall['openings'] if o['label']==hood['window'])
    ax,ay=wall['a']; bx,by=wall['b']
    if abs(ay-by)>.001:
        raise ValueError('Projecting front window requires a horizontal wall in plan')
    direction=1 if bx>ax else -1
    L,R=sorted((ax+direction*op['offsetFt'],ax+direction*(op['offsetFt']+op['widthFt'])))
    floor=wall['bottomFt']+op['sillFt']; head=floor+op['heightFt']
    a,b=hood['xFt']; face=hood['faceYFt']; z,Z=hood['zFt']; finish=hood['wallFinish']
    if not a<L<R<b or face>=ay or not z<floor<head<Z:
        raise ValueError('Dormer cheek and lintel must surround the source window')
    box('Dormer left brick cheek',finish,a,L,face,ay+.055,z,Z)
    box('Dormer right brick cheek',finish,R,b,face,ay+.055,z,Z)
    box('Dormer lower apron',finish,L,R,face,ay+.055,z,floor)
    box('Dormer head bridge',finish,L,R,face,ay+.055,head,Z)
    box('Dormer eave cap','trim',a-.15,b+.15,face-.13,ay-.45,Z-.095,Z+.105)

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
roof_finishes={a['name']:a.get('finish','roof') for a in j['roofs']}
roof_stories['Porch roof']=0
plan_bearings={}
def roof_edge(name,i,a,b,bearing,wall_height):
    roof_trim_queue.append((name,i,a,b,bearing,wall_height))

def emit_roof_edge(name,i,a,b,bearing,wall_height):
    fascia=f'{name} fascia {i}'; soffit=f'{name} soffit {i}'; wall=f'{name} plumb bearing {i}'
    aa,bb=bearing
    detail=j.get('profiledEaves',{}).get(name)
    if detail:
        # Two shadow lines, kept under the same continuous edge instead of hanging below the valley.
        rail(fascia,'trim',a,b,.16,.30)
        aa0,bb0=Vector(a),Vector(b)
        rail(f'{name} fascia shadow {i}','trim',aa0-Vector((0,0,.24)),bb0-Vector((0,0,.24)),.225,.12)
    else:
        rail(fascia,'trim',a,b,.11,.23)
    slabv=[tuple(v) for v in (Vector(a)-Vector((0,0,.22)),Vector(b)-Vector((0,0,.22)),Vector(bb)-Vector((0,0,.22)),Vector(aa)-Vector((0,0,.22)))]
    mesh(soffit,slabv+[(x,y,z-.075) for x,y,z in slabv],BOX,'trim')
    host=plan_bearings.get((name,str(i).split('-')[0]),plan_bearings.get(name))
    if host:
        z=host['topFt']
        mesh(wall,[(aa[0],aa[1],aa[2]-.22),(bb[0],bb[1],bb[2]-.22),
                   (bb[0],bb[1],z),(aa[0],aa[1],z)],[(0,1,2,3)],j.get('gableFinish','siding'))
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
         +[(k,i,i+n,k+n) for i,k in perimeter.values()], roof_finishes.get(name,'roof'))

for r in j['roofs']:
    x,X=r['x']; y,Y=r['y']; h,z=r['eave'],r['ridge']; m=(x+X)/2
    name=r['name']
    if r['kind']=='shed':
        p=[(x,y,h),(X,y,h),(X,Y,z),(x,Y,z)]
        surface(name,p,[(0,1,2,3)])
        inset=r.get('insetFt',.6)
        roof_edge(name,0,p[0],p[1],[(a,b+inset,c) for a,b,c in p[:2]],0)
        if side := r.get('sideClosure'):
            xb=x+inset if side=='left' else X-inset
            base=r['wallTopFt']
            mesh(name+' plumb garage gable',[(xb,y+inset,base),(xb,Y-inset,base),
                (xb,Y-inset,z-(z-h)*inset/(Y-y)-.12),(xb,y+inset,max(base,h-.12))],
                [(0,1,2,3)],j.get('gableFinish','siding'))
    elif r['kind']=='crossGable':
        m=(y+Y)/2
        p=[(x,y,h),(x,m,z),(x,Y,h),(X,y,h),(X,m,z),(X,Y,h)]
        surface(name,p,[(1,4,3,0),(2,5,4,1)])
        inset=r.get('insetFt',.7)
        for idx,(a,b,dx,dy) in enumerate(((0,1,inset,0),(1,2,inset,0),
                                (4,3,-inset,0),(5,4,-inset,0),
                                (3,0,0,inset),(2,5,0,-inset))):
            edge='front' if idx==4 else 'rear' if idx==5 else None
            if edge in r.get('eaveWalls',{}):
                for wid in r['eaveWalls'][edge]:
                    host=next(w for w in j['elevations'] if (w['story'],w['wall'])==(r['story'],wid))
                    L0,R0=sorted((host['a'][0],host['b'][0]))
                    if abs(host['a'][1]-host['b'][1])>.001 or R0<=x or L0>=X:
                        raise ValueError(f'Invalid cross-gable eave host {name}/{wid}')
                    a0,b0=max(x,L0),min(X,R0)
                    key=f'{idx}:{wid}'
                    plan_bearings[name,key]=host
                    yy=y if edge=='front' else Y
                    roof_edge(name,key,(a0,yy,h),(b0,yy,h),
                              [(a0,host['a'][1],h),(b0,host['a'][1],h)],0)
                continue
            roof_edge(name,idx,p[a],p[b],[(i+dx,k+dy,l) for i,k,l in (p[a],p[b])],0)
        for xx in (x+inset,X-inset):
            mesh(name+' plumb end closure',[(xx,y,h-.22),(xx,m,z-.22),(xx,Y,h-.22)],
                 [(0,1,2)],j.get('gableFinish','siding'))
    elif r['kind']=='hip':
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
        section=[(x+(X-x)*u,h+(z-h)*v) for u,v in r.get('rakeSection',[(0,0),(.5,1),(1,0)])]
        n=len(section)
        pts=[(px,y,zz) for px,zz in section]+[(px,Y,zz) for px,zz in section]
        surface(name,pts,[(k,k+n,k+1+n,k+1) for k in range(n-1)])
        m=(x+X)/2
        p=[(x,y,h),(m,y,z),(X,y,h),(x,Y,h),(m,Y,z),(X,Y,h)]
        # Inset triangular face is constant in y. Soffit returns are built from the very same rake.
        if walls := r.get('frontWallRuns'):
            runs=[]
            for k in walls:
                w=next(w for w in j['elevations'] if (w['story'],w['wall'])==(r['story'],k))
                a,b=w['a'],w['b']
                if abs(a[1]-b[1])>.00001:
                    raise ValueError(f'Front roof bearing must be horizontal in plan: {name}/{k}')
                lo,hi=sorted((a[0],b[0]))
                if min(hi,X)>max(lo,x):
                    runs.append((lo,hi,w))
            def rake_z(v):
                return rake_height(v,section)
            for i,(lo,hi,w) in enumerate(sorted(runs,key=lambda run:run[0])):
                inset=w['a'][1]
                a=x if i==0 else max(x,lo)
                b=X if i==len(runs)-1 else min(X,hi)
                cuts=[a,*[k for k,zz in section if a<k<b],b]
                for sub,(lo1,hi1) in enumerate(zip(cuts,cuts[1:])):
                    key=f'{i}:{sub}'
                    plan_bearings[name,key]=w
                    ends=[(v,y,rake_z(v)) for v in (lo1,hi1)]
                    pad=[(max(lo,min(v,hi)),inset,rake_z(v)) for v in (lo1,hi1)]
                    roof_edge(name,key,*ends,pad,0)
            foot=lambda v:(v[0],y+.84,v[2])
        elif 'frontBearingWall' in r:
            host=next(w for w in j['elevations'] if (w['story'],w['wall'])==(r['story'],r['frontBearingWall']))
            assert abs(host['a'][1]-host['b'][1])<1e-6
            plan_bearings[name]=host
            lo,hi=sorted((host['a'][0],host['b'][0]))
            foot=lambda v:(max(lo,min(v[0],hi)),host['a'][1],v[2])
        else:
            foot=lambda v:(v[0],y+.84,v[2])
            if r.get('fillFront',True):
                inner=[(f[0],f[1],f[2]-.29) for f in map(foot,p[:3])]
                mesh(name+' gable wall',inner,[(0,1,2)],j.get('gableFinish','siding'))
        if not walls:
            for i in (0,1):
                roof_edge(name,i,p[i],p[i+1],[foot(v) for v in p[i:i+2]],0)
        closure_story=r.get('closureStory',r['story'])
        for key in r.get('plumbClosures',[]):
            # The actual traced plan wall continues straight up to the roof.
            # This also closes short perpendicular bay returns between rake runs.
            w=next(w for w in j['elevations'] if (w['story'],w['wall'])==(closure_story,key))
            (a,b),(A,B)=w['a'],w['b']
            if abs(a-A)>.00001 or not x<=a<=X:
                raise ValueError(f'Invalid gable side or bay return host: {name}/{key}')
            lo,hi=max(y,min(b,B)),min(Y,max(b,B))
            H=rake_height(a,section)-.13
            if hi<=lo or H<=w['topFt']:
                raise ValueError(f'Roof does not cover its plumb wall closure: {name}/{key}')
            mesh(f'L{closure_story}-gable-closure-{name}-{key}',
                 [(a,lo,w['topFt']),(a,hi,w['topFt']),(a,hi,H),(a,lo,H)],
                 [(0,1,2,3)],j.get('gableFinish','siding'))
        if 'rearPlumbWall' in r:
            key=r['rearPlumbWall']
            w=next(w for w in j['elevations'] if (w['story'],w['wall'])==(closure_story,key))
            (lo,a),(hi,b)=w['a'],w['b']
            lo,hi=sorted((lo,hi))
            if abs(a-b)>.001 or not (x<=lo<m<hi<=X and y<=a<=Y):
                raise ValueError(f'Invalid rear gable wall host {name}')
            def high(px):
                return rake_height(px,section)-.13
            mesh(f'L{closure_story}-rear-gable-{name}',
                 [(lo,a,w['topFt']),(hi,a,w['topFt']),(hi,a,high(hi)),(m,a,high(m)),(lo,a,high(lo))],
                 [(0,1,2,3,4)],j.get('gableFinish','siding'))
        elif r.get('fillRear',True):
            rear=[(v[0],Y-.62,v[2]-.29) for v in p[3:]]
            mesh(name+' rear gable wall',rear,[(2,1,0)],j.get('gableFinish','siding'))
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
        if r.get('ovalVent'):
            xx,yy,zz=m,y+.76,z-3.23
            for name_,rx,rz,depth,mat in (('moulded oval surround',.61,.82,.14,'trim'),('recessed oval vent',.43,.63,.18,'shutter')):
                vs=[(xx+rx*math.cos(2*math.pi*k/48),yy-depth,zz+rz*math.sin(2*math.pi*k/48)) for k in range(48)]
                mesh(name+' '+name_,vs,[tuple(range(48))],mat)
            for k in range(9):
                off=(k-4)*.12; span=.405*math.sqrt(1-(off/.64)**2)
                box(name+' vent blade','trim',xx-span,xx+span,yy-.212,yy-.173,zz+off,zz+off+.035)
        elif r.get('vent'):
            box(name+' attic vent','trim',m-.63,m+.63,y+.68,y+.85,z-3.32,z-1.16)
            for i in range(11):
                lo=z-3.17+i*.16
                box(name+' attic louvre','siding',m-.48,m+.48,y+.599,y+.685,lo,lo+.085)

p=j['porch']; x,X,y,Y,h,z=(p[k] for k in ('x0','x1','y0','y1','eave','ridge')); deck=p['deck']; A=p['stepX0']; B=p['stepX1']
if p.get('roofless'):
    pass
elif curve:=p.get('rakeProfileFt'):
    pts=[(a,y-.32,b) for a,b in curve]+[(a,Y,b+p['rearRiseFt']) for a,b in curve]
    N=len(curve)
    surface('Porch roof',pts,[(i,i+1,i+1+N,i+N) for i in range(N-1)])
    for i in range(N-1):
        a,b=pts[i:i+2]
        roof_edge('Porch roof',i,a,b,[(px,y+.18,pz) for px,_,pz in (a,b)],0)
        mesh(f'L0-entry-rake-wall-{i}',
             [(a[0],y+.18,h-.1),(b[0],y+.18,h-.1),(b[0],y+.18,b[2]-.22),(a[0],y+.18,a[2]-.22)],
             [(0,1,2,3)],j.get('gableFinish','siding'))
else:
    q=[(x-.34,y-.32,h),(X+.34,y-.32,h),(X+.34,Y,z),(x-.34,Y,z)]
    surface('Porch roof',q,[(0,1,2,3)])
    roof_edge('Porch roof',0,q[0],q[1],[(x,y+.18,h),(X,y+.18,h)],0)
for item in j.get('chimneys',[]):
    cx,cy=item['centerFt']; w,d=item['sizeFt']
    lo,hi=item['heightFt']
    box('Masonry chimney',item.get('finish','brick'),cx-w/2,cx+w/2,cy-d/2,cy+d/2,lo,hi)
    box('Chimney coping','trim',cx-w/2-.14,cx+w/2+.14,cy-d/2-.14,cy+d/2+.14,hi,hi+.2)
for i,(left,right,y,z) in enumerate(j.get('corniceReturns',[])):
    # The horizontal apron stops where the two projecting masses actually meet.
    for k,(depth,a,b) in enumerate(((.17,-.36,.06),(.29,-.24,-.09),(.39,-.12,.015))):
        box(f'Facade cornice return {i}:{k}','trim',left,right,y-depth,y+.065,z+a,z+b)
for story,wid,height in j.get('eaveWallInfill',[]):
    host=next(w for w in j['elevations'] if (w['story'],w['wall'])==(story,wid))
    a,b=host['a'],host['b']; z0=host['topFt']; mat=j.get('gableFinish','siding')
    if abs(a[0]-b[0])<.001:
        x=a[0]; ya,yb=sorted((a[1],b[1]))
        inner=x+(-.11 if b[1]>a[1] else .11)
        box(f'L{story}-eave-infill-{wid}',mat,min(x,inner),max(x,inner),ya,yb,z0,height)
    else:
        y=a[1]; xa,xb=sorted((a[0],b[0]))
        inner=y+(.11 if b[0]>a[0] else -.11)
        box(f'L{story}-eave-infill-{wid}',mat,xa,xb,min(y,inner),max(y,inner),z0,height)
for left,right,front,back,z in j.get('windowBoxes',[]):
    box('Window planter box','trim',left,right,front,back,z,z+.36)
    box('Window planter soil','inside',left+.10,right-.10,front+.09,back-.04,z+.35,z+.38)
for n,item in enumerate(j.get('facadeRails',[])):
    x0,y0,x1,y1,z0,z1=item
    tag=f'Facade guard {n+1}'
    rail(tag+' cap','joinery',(x0,y0,z1),(x1,y1,z1),.12,.12)
    rail(tag+' bottom','joinery',(x0,y0,z0+.19),(x1,y1,z0+.19),.08,.09)
    span=math.hypot(x1-x0,y1-y0)
    count=max(2,round(span/.42))
    for k in range(count+1):
        t=k/count
        xx=x0+(x1-x0)*t;yy=y0+(y1-y0)*t
        box(tag+f' picket {k}','joinery',xx-.039,xx+.039,yy-.039,yy+.039,z0+.19,z1)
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
        mesh(name,v,f,roof_finishes.get(name,'roof'))
    for r in j['roofs']:
        if not (count:=r.get('standingSeams')):
            continue
        name=r['name'];sx,sX=r['x'];sy,sY=r['y'];sh,sz=r['eave'],r['ridge']
        for i in range(1,count):
            a=sx+(sX-sx)*i/count
            la=(a,sy,sh);lb=(a,sY,sz)
            for jf,(lo,hi) in enumerate(exposed_intervals(name,roof_stories[name],(la,lb),roof_patches,min_clear=.0001)):
                u,v=[(pt[0],pt[1],pt[2]+.052) for pt in (interp(la,lb,lo),interp(la,lb,hi))]
                rail(f'{name} standing seam {i}:{jf}',r['finish'],u,v,.038,.046)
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
        pts=segmental_arch(center,W,spring,crown,pieces=19)
        if portal.get('profiled'):
            face,inside=portal.get('faceYFt',front),portal.get('returnYFt',back)
            fill=portal.get('fieldFinish','stone'); stone=portal.get('trimFinish','archTrim')
            band=portal.get('trimWidthFt',.35); outer=segmental_arch(center,W+2*band,spring,crown+band,pieces=19)
            for n,((l,r),(l1,r1)) in enumerate(zip(zip(pts,pts[1:]),zip(outer,outer[1:]))):
                face4=[(x,face-.09,z) for x,z in (l,r,r1,l1)]
                mesh(f'Masonry arch surround {n+1:02}',face4+[(x,face+.07,z) for x,_,z in face4],BOX,stone)
                tunnel=[(x,y,z+.01) for y in (face+.035,inside) for x,z in (l,r)]
                mesh(f'Masonry arch soffit {n+1:02}',tunnel,[(0,1,3,2)],fill)
                if 'spandrelToFt' in portal:
                    top=portal['spandrelToFt']
                    face4=[(l1[0],face,l1[1]),(r1[0],face,r1[1]),(r1[0],face,top),(l1[0],face,top)]
                    mesh(f'Masonry arch field {n+1:02}',face4+[(x,face+.23,z) for x,_,z in face4],BOX,fill)
            for a,b in ((L-band,L),(R,R+band)):
                box('Masonry arch jamb',stone,a,b,face-.09,face+.10,deck,spring+.018)
                box('Masonry arch reveal',fill,a,b,face+.045,inside,deck,spring)
            if 'spandrelToFt' in portal:
                x0,x1=portal['spandrelWidthFt']
                for a,b in ((x0,L-band),(R+band,x1)):
                    box('Masonry entry wall around surround',fill,a,b,face,
                        min(inside,face+portal.get('spandrelWallDepthFt',3.0)),deck,portal['spandrelToFt'])
        else:
            box('Masonry entry left pier','stone',L-pier,L,front,back,deck,spring+.10)
            box('Masonry entry right pier','stone',R,R+pier,front,back,deck,spring+.10)
            for n,((x1,z1),(x2,z2)) in enumerate(zip(pts,pts[1:])):
                span_top=crown+.62
                patch=[(x1,front,z1),(x2,front,z2),(x2,front,span_top),(x1,front,span_top)]
                mesh(f'Masonry portal arch {n+1}',patch+[(x,back,z) for x,_,z in patch],[f[::-1] for f in BOX],'stone')
            for a,b in ((L-pier,L),(R,R+pier)):
                box('Masonry entry spandrel','stone',a,b,front,back,spring+.10,crown+.62)
        if fixture:=portal.get('lantern'):
            # Wall-mounted, above the opening, without bridging its clear span.
            lampY=portal.get('faceYFt',front)-.30; Z=fixture['topFt']
            box('Entry lantern backplate','joinery',center-.082,center+.082,lampY+.09,lampY+.28,Z-.51,Z-.08)
            rail('Entry lantern arm','joinery',(center,lampY+.25,Z-.20),(center,lampY-.13,Z-.27),.08,.07)
            box('Entry lantern light housing','trim',center-.13,center+.13,lampY-.27,lampY+.01,Z-1.05,Z-.35)
            for dx in (-.16,.16):
                box('Entry lantern vertical frame','joinery',center+dx-.027,center+dx+.027,lampY-.30,lampY+.023,Z-1.10,Z-.29)
            for v in (Z-1.10,Z-.30):
                box('Entry lantern dark cap','joinery',center-.19,center+.19,lampY-.32,lampY+.045,v,v+.075)
        if stoop:=p.get('entrySteps'):
            for i,(dist,zTop) in enumerate(stoop):
                box(f'Entry approach tread {i+1}','walk',A,B,y-dist,y+.055,grade,zTop)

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
if detail:
    wood='indoorOak'
    for story,data in enumerate(detail['floors']):
        base=j['levels'][story]['baseFt']
        def finish_prism(tag,mat,sections,o):
            n=len(sections[0][0]); m=len(sections)
            vv=[(*to_world(o,u,v),base+z) for ring,z in sections for u,v in ring]
            # The first and last sections are simple convex polygons; side
            # quads include the downward-facing inner basin walls.
            faces=[tuple(reversed(range(n))),tuple(range((m-1)*n,m*n))]
            faces.extend((k*n+i,k*n+(i+1)%n,(k+1)*n+(i+1)%n,(k+1)*n+i)
                         for k in range(m-1) for i in range(n))
            mesh(tag,vv,faces,mat)
        for name,r in data['rooms'].items():
            if r['type'] in ('wet','garage'):
                slab('I-flooring-'+name+':finish','tile' if r['type']=='wet' else 'walk',r['ring'],base+.002,base+.013)
        by_id={entry['id']:entry for entry in data['fixtures']}
        for w in data['walls'].values():
            for i,(lo,hi,z,Z) in enumerate(walls_pieces(w)):
                slab('I-'+w['id']+':'+str(i),'drywall',signed_rect(w,lo,hi,w['thicknessFt']/2),z,Z)
                if z==base and hi-lo>.20:
                    for k,side in enumerate((-1,1)):
                        toe=w['thicknessFt']/2
                        for tier,over,bottom,height in ((0,.054,0,.41),(1,.030,.41,.46)):
                            offsets=(side*toe,side*(toe+over))
                            a,b=sorted(offsets)
                            ring=[wall_point(w,t,s) for t,s in ((lo+.07,a),(hi-.07,a),(hi-.07,b),(lo+.07,b))]
                            slab(f'I-skirting-{w["id"]}:{i}-{k}-{tier}','paintedMillwork',ring,base+bottom,base+height)
            for d in w['doors']:
                lo=d['stationFt'];hi=lo+d['widthFt'];top=base+d['heightFt']
                tag='I-'+d['id'];n={'single':1,'double':2,'bifold':4}[d['operation']]
                for k in range(n):
                    a=lo+(hi-lo)*k/n+.035;b=lo+(hi-lo)*(k+1)/n-.035
                    slab(tag+f':leaf-{k}','paintedMillwork',signed_rect(w,a,b,.055),base+.035,top-.035)
                    for panel,(z,Z) in enumerate(((.28,2.55),(2.76,6.30))):
                        if b-a>.40:
                            slab(tag+f':panel-{k}-{panel}','drywall',signed_rect(w,a+.12,b-.12,.064),base+z,base+Z)
                    if n<4:
                        pos=(b-.13 if d['hinge']==0 else a+.13) if n==1 else (b-.13 if k==0 else a+.13)
                        slab(tag+f':latch-{k}','metal',signed_rect(w,pos-.035,pos+.035,.12),base+2.94,base+3.03)
                for k,(a,b) in enumerate(((lo,lo+.042),(hi-.042,hi))):
                    slab(tag+f':jamb{k}','paintedMillwork',signed_rect(w,a,b,w['thicknessFt']/2+.040),base,top)
                    u=(lo-.15,lo+.016) if k==0 else (hi-.016,hi+.15)
                    slab(tag+f':casing{k}','paintedMillwork',signed_rect(w,*u,w['thicknessFt']/2+.036),base,top+.12)
                slab(tag+':head','paintedMillwork',signed_rect(w,lo-.15,hi+.15,w['thicknessFt']/2+.036),top-.05,top+.12)
        for o in data['fixtures']:
            x,y,X,Y=o['rect']; typ=o['type']
            mat=wood if typ in ('cabinet','island','shelf') else 'trim'
            tag='I-'+o['id']
            z=base+o['heightFt']
            if parts:=components(o,by_id):
                for name,finish,sect in parts:
                    finish_prism(tag+':'+name,finish,sect,o)
            elif typ=='bed':
                box(tag+':frame',wood,x,X,y,Y,base+.12,base+.86)
                box(tag+':mattress','linenInterior',x+.04,X-.04,y+.04,Y-.04,base+.85,z)
                box(tag+':headboard',wood,x,X,Y-.11,Y,base+.30,z+1.13)
                for i,t in enumerate((.08,.54)):
                    box(tag+':pillow'+str(i),'trim',x+(X-x)*t,x+(X-x)*(t+.38),Y-(Y-y)*.27,Y-(Y-y)*.08,z,z+.21)
            elif typ=='sofa':
                box(tag+':seat','linenInterior',x,X,y,Y,base+.16,base+1.34)
                box(tag+':back','trim',x,X,y,y+(Y-y)*.19,base+1.34,z)
                for i,(u,U) in enumerate(((x,x+.21),(X-.21,X))):
                    box(tag+':arm'+str(i),'trim',u,U,y,Y,base+1.34,z-.34)
            elif typ=='table':
                box(tag+':top',wood,x,X,y,Y,z-.12,z)
                for i,(u,v) in enumerate(((x+.17,y+.17),(X-.17,y+.17),(x+.17,Y-.17),(X-.17,Y-.17))):
                    box(tag+':leg'+str(i),wood,u-.09,u+.09,v-.09,v+.09,base,z-.12)
            else:
                box(tag+':body',mat,x,X,y,Y,base,z)
                if typ in ('cabinet','island','range'):
                    box(tag+':top','trim',x-.025,X+.025,y-.025,Y+.025,z,z+.06)
        for o in data['outdoors']:
            x,y,X,Y=o['rect']; z=base+o['offsetFt']
            box('I-'+o['id']+':deck','walk',x,X,y,Y,z-.26,z)
            for k,(a,b,H) in enumerate(o['columns']):
                box('I-'+o['id']+':post'+str(k),'trim',a-.22,a+.22,b-.22,b+.22,z,H)
    for t in detail['stairs']['treads']:
        slab('I-main-stair:'+t['id'],wood,t['ring'],t['topFt']-.15,t['topFt'])
    z=j['levels'][1]['baseFt']
    for i,(a,b) in enumerate(detail['stairs']['guards']):
        rail(f'I-main-guard:{i}-top','joinery' if 'joinery' in mats else 'trim',(*a,z+3),(*b,z+3),.13,.14)
        for k in range(9):
            at=(k+.5)/9
            x=a[0]+(b[0]-a[0])*at;y=a[1]+(b[1]-a[1])*at
            box(f'I-main-guard:{i}-post{k}','trim',x-.045,x+.045,y-.045,y+.045,z,z+3)
else:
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
    if j.get('sitePhotoTextures'):
        assets=HERE.parent/'gladeview-source'/'assets'
        for material_name,diffuse,normal,tile,relief in (
            ('lawn','mown-grass.jpg','mown-grass_n.jpg',2.4,.50),
            ('walk','concrete.jpg','concrete_n.jpg',1.8,.29),
        ):
            mat=mats[material_name];nt=mat.node_tree; N=nt.nodes; link=nt.links
            b=N.get('Principled BSDF')
            coords=N.new('ShaderNodeTexCoord')
            scale=N.new('ShaderNodeVectorMath');scale.operation='SCALE';scale.inputs[3].default_value=1/tile
            link.new(coords.outputs['Object'],scale.inputs[0])
            tex=N.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(str(assets/diffuse),check_existing=True)
            tex.projection='BOX';tex.projection_blend=.12
            link.new(scale.outputs[0],tex.inputs['Vector'])
            if material_name=='lawn':
                # The bundled scan has deliberately neutral albedo.
                tint=N.new('ShaderNodeMixRGB');tint.blend_type='MULTIPLY';tint.inputs[0].default_value=1
                tint.inputs[2].default_value=(.29,.45,.17,1)
                link.new(tex.outputs['Color'],tint.inputs[1]);link.new(tint.outputs[0],b.inputs['Base Color'])
            else:
                link.new(tex.outputs['Color'],b.inputs['Base Color'])
            nn=N.new('ShaderNodeTexImage');nn.image=bpy.data.images.load(str(assets/normal),check_existing=True)
            nn.image.colorspace_settings.name='Non-Color'
            nn.projection='BOX';nn.projection_blend=.12
            link.new(scale.outputs[0],nn.inputs['Vector'])
            nmap=N.new('ShaderNodeNormalMap');nmap.inputs['Strength'].default_value=relief
            link.new(nn.outputs[0],nmap.inputs['Color']);link.new(nmap.outputs[0],b.inputs['Normal'])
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
        if not j.get('sitePhotoTextures'):
            lighting.patch('dark mulch soil',(81,55,38),[((x*FT),(y*FT),grade*FT-.006)
                for x,y in ((-.8,-8.5),(12.5,-8.5),(12.5,-5.8),(-1.15,-5.9))])
    for x,y in j.get('landscapePlantsFt', plants):
        size=lighting.rng.uniform(.22,.43)
        lighting.leaves(x*FT,y*FT,grade*FT+size*.71,size,1100,.038)
    for x,y,H in j.get('entryPlantingsFt',[]):
        for n in range(5):
            frac=(n+.9)/5
            rad=max(.11,H*.25*(1-frac*.66))*FT
            lighting.leaves(x*FT,y*FT,grade*FT+H*FT*frac,rad,790,.033,
                            palette=[(35,68,33),(49,82,36),(64,93,44),(86,112,58)])
    for left,right,front,back,z in j.get('windowBoxes',[]):
        xx=(left+right)/2; yy=(front+back)/2
        for i in range(5):
            x=left+.18+(right-left-.36)*i/4
            lighting.leaves(x*FT,yy*FT,(z+.50)*FT,.155,450,.025,
                            palette=[(46,77,35),(69,103,49),(142,83,70),(179,102,92)])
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
        trees.extend(j.get('landscapeSideTrees',[(-5,11,11.8,3.8),(-13,27,13.6,4.8),(48,12,10.9,4.1),(57,26,13.4,4.5),(-6,39,11.4,3.3)]))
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
    if sky_strength:=j.get('referenceDaylightStrength'):
        nt=scene.world.node_tree
        env=nt.nodes.new('ShaderNodeTexEnvironment')
        env.image=bpy.data.images.load(str(HERE.parent/'gladeview-source'/'assets'/'daylight.hdr'),check_existing=True)
        nt.links.new(env.outputs['Color'],nt.nodes.get('Background').inputs[0])
        nt.nodes.get('Background').inputs['Strength'].default_value=sky_strength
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
    sun.rotation_euler=Vector(j.get('sunRayDirection',(-.48,.64,-.91) if wooded else (.25,.70,-.95))).to_track_quat('-Z','Y').to_euler()
    camera=j['camera']
    bpy.ops.object.camera_add(location=tuple(a*FT for a in camera['locationFt']))
    cam=bpy.context.object; cam.data.lens=camera['lensMm']
    direction=Vector(tuple(a*FT for a in camera['targetFt']))-cam.location
    cam.rotation_euler=direction.to_track_quat('-Z','Y').to_euler()
    scene.camera=cam
    scene.render.engine='CYCLES'; scene.cycles.samples=int(samples); scene.cycles.use_denoising=False; scene.cycles.adaptive_threshold=.035; scene.cycles.max_bounces=8 if j.get('detailedFinish') else 5
    scene.render.resolution_x=int(width);scene.render.resolution_y=round(int(width)*.77);scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='JPEG';scene.render.image_settings.quality=96
    scene.view_settings.view_transform='AgX'
    scene.render.filepath=str(out/'facade.jpg')
    bpy.ops.render.render(write_still=True)
    if wooded and j.get('secondaryEyeHeightRender',True):
        cam.location=Vector((7.5,-61,5.55))*FT
        cam.rotation_euler=(Vector((18.5,1.8,12.6))*FT-cam.location).to_track_quat('-Z','Y').to_euler()
        cam.data.lens=39
        scene.cycles.samples=min(int(samples),29)
        scene.render.resolution_x=min(int(width),1000);scene.render.resolution_y=round(min(int(width),1000)*.77)
        scene.render.filepath=str(out/'facade-eye-height.jpg')
        bpy.ops.render.render(write_still=True)
