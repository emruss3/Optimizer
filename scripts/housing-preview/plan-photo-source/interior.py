"""Shared plan-first interior geometry. All coordinates are in calibrated plan feet."""
from collections import deque
from html import escape
import math
import re
from fitout import (FORMS, axes, basin_rects, rect as local_rect, to_world, tub_rings,
                    oval, cutouts, peninsula_outline, shower_outline)

FIXTURES = {
    'cabinet': ('IfcFurniture', 2.9), 'island': ('IfcFurniture', 3),
    'vanity': ('IfcSanitaryTerminal', 2.85), 'sink': ('IfcSanitaryTerminal', 2.9),
    'wc': ('IfcSanitaryTerminal', 2.44), 'tub': ('IfcSanitaryTerminal', 1.65),
    'shower': ('IfcSanitaryTerminal', 6.8), 'range': ('IfcElectricAppliance', 2.9),
    'fridge': ('IfcElectricAppliance', 6.3), 'washer': ('IfcElectricAppliance', 3),
    'dryer': ('IfcElectricAppliance', 3), 'shelf': ('IfcFurniture', 5.78),
    'fireplace': ('IfcBuildingElementProxy', 3.7),
    'bed': ('IfcFurniture', 1.8), 'sofa': ('IfcFurniture', 2.5),
    'table': ('IfcFurniture', 2.45),
    'stool': ('IfcFurniture', 2.28),
}
BOX_FACES = [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
EPS=1e-6


def ring_rect(a):
    x,y,X,Y = a
    if not x < X or not y < Y:
        raise ValueError(f'Invalid rectangle {a}')
    return [(x,y),(X,y),(X,Y),(x,Y)]


def bounds(ring):
    x,y=zip(*ring)
    return [min(x),min(y),max(x),max(y)]


def in_ring(p, ring):
    x,y = p
    return sum((a[1]>y)!=(b[1]>y) and x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]
               for a,b in zip(ring,ring[1:]+ring[:1]))%2 == 1


def in_rect(p,b):
    return b[0] < p[0] < b[2] and b[1] < p[1] < b[3]


def slab_mesh(outline, holes, bottom, top):
    """Exact union of rectilinear grid cells. Internal faces are never emitted."""
    if any(a[0]!=b[0] and a[1]!=b[1] for a,b in zip(outline,outline[1:]+outline[:1])):
        raise ValueError('Interior slab perimeter must be rectilinear')
    xx=sorted({p[0] for p in outline}|{p[i] for p in holes for i in (0,2)})
    yy=sorted({p[1] for p in outline}|{p[i] for p in holes for i in (1,3)})
    cells={}
    for i,(x,X) in enumerate(zip(xx,xx[1:])):
        for j,(y,Y) in enumerate(zip(yy,yy[1:])):
            mid=((x+X)/2,(y+Y)/2)
            if in_ring(mid,outline) and not any(in_rect(mid,h) for h in holes):
                cells[i,j]=[(x,y),(X,y),(X,Y),(x,Y)]
    vertices=[]; faces=[]; lookup={}
    for (i,j),corners in cells.items():
        ids=[]
        for z in (bottom,top):
            for x,y in corners:
                v=(x,y,z)
                if v not in lookup:
                    lookup[v]=len(vertices);vertices.append(v)
                ids.append(lookup[v])
        for n,f in enumerate(BOX_FACES):
            if n<2 or [(i,j-1),(i+1,j),(i,j+1),(i-1,j)][n-2] not in cells:
                faces.append(tuple(ids[k] for k in f))
    return vertices,faces


def wall_point(w,t,n=0):
    a,b=w['a'],w['b']
    L=w['lengthFt']
    x,y=(b[0]-a[0])/L,(b[1]-a[1])/L
    return a[0]+x*t-y*n,a[1]+y*t+x*n


def signed_rect(w,lo,hi,half):
    return [wall_point(w,t,n) for t,n in ((lo,-half),(hi,-half),(hi,half),(lo,half))]


def walls_pieces(w):
    cursor=0
    for d in w['doors']:
        a,b=d['stationFt'],d['stationFt']+d['widthFt']
        if a>cursor+EPS:
            yield cursor,a,w['baseFt'],w['topFt']
        yield a,b,w['baseFt']+d['heightFt'],w['topFt']
        cursor=b
    if w['lengthFt']>cursor+EPS:
        yield cursor,w['lengthFt'],w['baseFt'],w['topFt']


def stair_treads(flights, rise, z0):
    """A flight is a linear run or a winder between explicitly traced nosings."""
    results=[]
    total=sum(f['steps'] for f in flights)
    for n,f in enumerate(flights):
        if f['kind']=='straight':
            a,b=f['start'],f['end']; L=math.dist(a,b); width=f['widthFt']
            if not L or width<=0:
                raise ValueError('Invalid straight flight')
            u,v=(b[0]-a[0])/L,(b[1]-a[1])/L
            stations=[[(a[0]+(b[0]-a[0])*t-v*h,a[1]+(b[1]-a[1])*t+u*h)
                       for h in (-width/2,width/2)] for t in (i/f['steps'] for i in range(f['steps']+1))]
        elif f['kind']=='winder':
            stations=f['nosings']
            if len(stations)!=f['steps']+1:
                raise ValueError('Winder requires each source-calibrated nosing')
        else:
            raise ValueError(f"Unsupported flight {f['kind']}")
        if n and not all(math.dist(a,b)<.02 for a,b in zip(prior,stations[0])):
            raise ValueError('Stair flights do not meet')
        for a,b in zip(stations,stations[1:]):
            ring=[a[0],a[1],b[1],b[0]]
            ring=list(dict.fromkeys(tuple(p) for p in ring))
            if len(ring)<3:
                raise ValueError('Collapsed tread')
            results.append(dict(id=f'T{len(results)+1:02}',flight=n,ring=ring,
                 topFt=z0+rise*(len(results)+1)/(total+1)))
        prior=stations[-1]
    return results


def compile_interior(model, profile):
    spec=profile['interior']
    floors=[]
    used=set()
    def once(name):
        if name in used or not re.fullmatch(r'[a-z0-9-]+',name):
            raise ValueError(f'Invalid or duplicate interior object id {name}')
        used.add(name);return name
    for story,(level,raw) in enumerate(zip(model['levels'],spec['floors'],strict=True)):
        z,Z=level['baseFt'],level['wallTopFt']
        walls={}
        for wid,a,b,th in raw['walls']:
            once(wid); L=math.dist(a,b)
            if L<.5 or not .2<=th<=1:
                raise ValueError(f'Invalid wall {wid}')
            walls[wid]=dict(id=wid,a=a,b=b,lengthFt=L,thicknessFt=th,baseFt=z,topFt=Z,doors=[])
        rooms={}
        for rid,name,box,kind in raw['rooms']:
            once(rid);r=ring_rect(box)
            if kind!='outdoor' and not in_ring(((box[0]+box[2])/2,(box[1]+box[3])/2),level['outlineFt']):
                raise ValueError(f'Room center is outside the plan: {rid}')
            dims=[box[2]-box[0],box[3]-box[1]]
            rooms[rid]=dict(id=rid,name=name,ring=r,type=kind,dimensionsFt=dims,
                            dimensionEvidence='calibrated plan trace',areaSf=round(dims[0]*dims[1],2))
        for key,faces in raw.get('dimensionFaces',{}).items():
            # A dimension face is [axis coordinate, signed offset, host id].
            for axis,pair in enumerate(faces):
                for v,offset,host in pair:
                    if host!='envelope':
                        w=walls[host]
                        if abs(w['a'][axis]-v)>EPS or abs(w['b'][axis]-v)>EPS or abs(abs(offset)-w['thicknessFt']/2)>EPS:
                            raise ValueError(f'Bad interior wall face reference: {key}/{host}')
                    elif not any(abs(u[axis]-v)<EPS and abs(b[axis]-v)<EPS for u,b in
                        zip(level['outlineFt'],level['outlineFt'][1:]+level['outlineFt'][:1])) or abs(abs(offset)-model['wallFt'])>EPS:
                        raise ValueError(f'Bad exterior wall face reference: {key}')
            rr=rooms[key]; xy=[sorted([v+s for v,s,h in pair]) for pair in faces]
            sx,sy=xy
            rr.update(ring=ring_rect([sx[0],sy[0],sx[1],sy[1]]),dimensionsFt=[sx[1]-sx[0],sy[1]-sy[0]],
                      dimensionEvidence='modeled finished wall faces',areaSf=(sx[1]-sx[0])*(sy[1]-sy[0]),dimensionFaces=faces)
        for key,zone in raw.get('sourceOpenZones',{}).items():
            # Open-plan rooms are anchored to the drawing's dimension bars, not new partitions.
            x,y=zone['anchorFt']; w,h=(n/12 for n in zone['printedInches'])
            room=rooms[key]
            if 'dimensionFaces' in room or min(w,h)<=0 or zone['anchorCorner'] not in ('NE','SE','NW','SW'):
                raise ValueError(f'Invalid printed-dimension zone {key}')
            x0=x-w if 'E' in zone['anchorCorner'] else x
            y0=y-h if 'N' in zone['anchorCorner'] else y
            r=ring_rect([x0,y0,x0+w,y0+h])
            if not all(in_ring(p,level['outlineFt']) for p in r):
                raise ValueError(f'Printed-dimension zone exceeds its floor {key}')
            room.update(ring=r,dimensionsFt=[w,h],dimensionEvidence='publisher printed dimensions; open zone',
                        areaSf=round(w*h,2),sourcePrintedInches=zone['printedInches'])
        for key,r in raw.get('spaceBoundaries',{}).items():
            room=rooms[key]
            ar=sum(x*Y-X*y for (x,y),(X,Y) in zip(r,r[1:]+r[:1]))/2
            if ('dimensionFaces' in room or 'sourcePrintedInches' in room or ar<=0 or len(r)<3
                    or not all(in_ring(p,level['outlineFt']) for p in r)):
                raise ValueError(f'Invalid traced clear-floor boundary: {key}')
            x,y,X,Y=bounds(r)
            room.update(ring=r,dimensionsFt=[X-x,Y-y],areaSf=round(ar,2),
                        dimensionEvidence='calibrated plan trace; max spans of shaped room')
        doors=[]
        graph={k:set() for k in rooms}
        for did,wid,lo,width,hinge,swing,connect in raw['doors']:
            once(did); w=walls[wid]
            if lo<.06 or width<=0 or lo+width>w['lengthFt']-.06 or hinge not in (0,1) or swing not in (-1,1):
                raise ValueError(f'Door outside host {did}')
            operation=raw.get('doorOperations',{}).get(did,'single')
            if operation not in ('single','double','bifold'):
                raise ValueError(f'Unknown interior door operation: {did}')
            d=dict(id=did,host=wid,stationFt=lo,widthFt=width,heightFt=6.67,hinge=hinge,swing=swing,connects=connect,operation=operation)
            a,b=connect
            if a==b: raise ValueError('Door must connect different spaces')
            graph[a].add(b);graph[b].add(a)
            doors.append(d);w['doors'].append(d)
        for w in walls.values():
            w['doors'].sort(key=lambda d:d['stationFt'])
            if any(a['stationFt']+a['widthFt']>b['stationFt']-EPS for a,b in zip(w['doors'],w['doors'][1:])):
                raise ValueError(f"Overlapping doors on {w['id']}")
        for a,b in raw.get('openLinks',[]):
            graph[a].add(b);graph[b].add(a)
        reachable=set(); queue=deque([raw['arrival']])
        while queue:
            a=queue.popleft()
            if a not in reachable:
                reachable.add(a);queue.extend(graph[a]-reachable)
        if reachable!=set(rooms):
            raise ValueError(f'Rooms without a documented connection: {set(rooms)-reachable}')
        fixtures=[]
        details=raw.get('fixtureDetails',{})
        for fid,kind,rid,geom in raw['fixtures']:
            once(fid);r=ring_rect(geom)
            if not in_ring(((geom[0]+geom[2])/2,(geom[1]+geom[3])/2),level['outlineFt']) or rid not in rooms:
                raise ValueError(f'Fixture outside floor or unassigned: {fid}')
            if profile.get('strictSourceFixtureContainment'):
                x,y,X,Y=geom
                xs=sorted({x,X,*[p[0] for p in level['outlineFt'] if x<p[0]<X]})
                ys=sorted({y,Y,*[p[1] for p in level['outlineFt'] if y<p[1]<Y]})
                if not all(in_ring(((a+b)/2,(c+d)/2),level['outlineFt'])
                           for a,b in zip(xs,xs[1:]) for c,d in zip(ys,ys[1:])):
                    raise ValueError(f'Fixture projects outside its floor: {fid}')
            cls,height=FIXTURES[kind]
            opt=details.get(fid,{})
            if opt.get('approach','S') not in ('S','N','W','E') or opt.get('basins',1) not in (1,2):
                raise ValueError(f'Invalid fixture orientation or basin count: {fid}')
            if opt.get('form') is not None and FORMS.get(opt['form'])!=kind:
                raise ValueError(f'Invalid fixture form: {fid}')
            if opt.get('form')=='utility-stand' and opt.get('basins',1)!=1:
                raise ValueError(f'Utility stand requires one basin: {fid}')
            if set(opt)-{'approach','basins','form','host'}:
                raise ValueError(f'Unknown fixture detail on {fid}')
            fixtures.append(dict(id=fid,type=kind,room=rid,rect=geom,ring=r,ifcClass=cls,heightFt=height,
                                 approach='S') | opt)
        by_id={f['id']:f for f in fixtures}
        if set(details)-set(by_id) or set(raw.get('doorOperations',{}))-{d['id'] for d in doors}:
            raise ValueError('Interior construction detail is not attached to a source element')
        for o in fixtures:
            if 'host' not in o:
                continue
            host=by_id[o['host']]
            if (o['type']!='sink' or o.get('form')=='utility-stand'
                    or host['type'] not in ('cabinet','island') or host['room']!=o['room']):
                raise ValueError(f"Invalid sink worktop host: {o['id']}")
            o['heightFt']=host['heightFt']
            host.setdefault('insets',[]).append(o['id'])
        for o in fixtures:
            if o['type'] not in ('cabinet','island','vanity'):
                continue
            w,d=axes(o); cuts=cutouts(o,by_id)
            if o.get('form')=='curved-peninsula' and cuts:
                raise ValueError(f"Curved worktop with unreviewed cutout: {o['id']}")
            if any(not (.012<x<X<w-.012 and .012<y<Y<d-.012) for x,X,y,Y in cuts):
                raise ValueError(f"Sink cutout outside finished worktop: {o['id']}")
            if any(min(X,B)-max(x,b)>EPS and min(Y,D)-max(y,c)>EPS for i,(x,X,y,Y) in enumerate(cuts)
                   for b,B,c,D in cuts[:i]):
                raise ValueError(f"Overlapping worktop cutouts: {o['id']}")
        outdoors=[]
        for oid,name,box,offset,columns in raw.get('outdoors',[]):
            once(oid); outdoors.append(dict(id=oid,name=name,rect=box,ring=ring_rect(box),offsetFt=offset,columns=columns))
        review_views=[]
        for name,key,eye in raw.get('reviewViews',[]):
            once('review-'+name)
            if key not in rooms or len(eye)!=3 or not all(math.isfinite(i) for i in eye) or not (.35<eye[2]<=2.5):
                raise ValueError(f'Invalid interior detail camera: {name}')
            review_views.append(dict(name=name,room=key,eye=eye))
        floors.append(dict(walls=walls,rooms=rooms,doors=doors,fixtures=fixtures,outdoors=outdoors,reviewViews=review_views,
                           arrival=raw['arrival'],openLinks=raw.get('openLinks',[])))
    s=spec['stairs']; void=s['upperVoidFt']; opening=ring_rect(void)
    levels=model['levels']
    for x,y in opening:
        if not in_ring((x+(void[0]+void[2]-2*x)*.001,y+(void[1]+void[3]-2*y)*.001),levels[1]['outlineFt']):
            raise ValueError('Stair void not supported by the upper plan')
    treads=stair_treads(s['flights'],levels[1]['baseFt']-levels[0]['baseFt'],levels[0]['baseFt'])
    # The study uses a clear opening over the full upper stair footprint.
    if any(not (void[0]-EPS<=x<=void[2]+EPS and void[1]-EPS<=y<=void[3]+EPS)
           for t in treads for x,y in t['ring']):
        raise ValueError('Upper slab opening does not cover the stair')
    return dict(floors=floors,stairs=dict(**s,treads=treads),roomEvidence=spec['roomEvidence'])


def feet(n):
    inch=round(n*12)
    return f"{inch//12}′{inch%12}″"


def draw_layer(interior, story, line):
    f=interior['floors'][story]; stair=interior['stairs']; parts=[]
    def pts(r):
        return ' '.join(f'{x:.4f},{-y:.4f}' for x,y in r)
    def poly(r,style):
        return f'<polygon points="{pts(r)}" {style}/>'
    def text(x,y,s,size=.6,more=''):
        return f'<text x="{x:.4f}" y="{-y:.4f}" font-size="{size}" text-anchor="middle" {more}>{escape(s)}</text>'
    for room in f['rooms'].values():
        x,y,X,Y=bounds(room['ring']); kind=room['type']
        colors={'garage':'#dddcd7','wet':'#e4edeb','service':'#eeece3','bed':'#f1e7df','living':'#f5eee4','hall':'#f0eee7'}
        parts.append(poly(room['ring'],f'fill="{colors.get(kind,"#f8f5ed")}" data-room="{room["id"]}"'))
    for e in f['outdoors']:
        parts.append(poly(e['ring'],f'fill="#ede1d2" stroke="#937a63" stroke-width=".10" stroke-dasharray=".3 .15" data-outdoor="{e["id"]}"'))
        x,y,X,Y=e['rect'];parts.append(text((x+X)/2,(y+Y)/2,e['name'],.66))
    for w in f['walls'].values():
        for lo,hi,z,Z in walls_pieces(w):
            if abs(z-w['baseFt'])<EPS:
                parts.append(poly(signed_rect(w,lo,hi,w['thicknessFt']/2),f'fill="#423c38" data-wall="{w["id"]}"'))
        for d in w['doors']:
            lo=d['stationFt'];hi=lo+d['widthFt']; h=lo if d['hinge']==0 else hi
            if d['operation']=='bifold':
                span=(hi-lo)/2
                for q,sign in ((lo,1),(hi,-1)):
                    a=wall_point(w,q);b=wall_point(w,q+sign*.35*span,d['swing']*.36*span)
                    c=wall_point(w,q+sign*.70*span)
                    parts.append(f'<polyline data-interior-door="{d["id"]}" points="{pts([a,b,c])}" fill="none" stroke="#82664d" stroke-width=".10"/>')
                continue
            if d['operation']=='double':
                span=(hi-lo)/2
                for i,q in enumerate((lo,hi)):
                    a=wall_point(w,q);b=wall_point(w,lo+span)
                    c=wall_point(w,q,d['swing']*span)
                    sw=int(d['swing']==(1 if i else -1))
                    parts.append(f'<path data-interior-door="{d["id"]}" d="M {b[0]} {-b[1]} A {span} {span} 0 0 {sw} {c[0]} {-c[1]}" fill="none" stroke="#82664d" stroke-width=".07"/>')
                    parts.append(line(a,c,'stroke="#82664d" stroke-width=".10"'))
                continue
            end=hi if d['hinge']==0 else lo
            a=wall_point(w,h)
            b=wall_point(w,end)
            c=wall_point(w,h,d['swing']*d['widthFt'])
            sw=1 if d['swing']==(1 if h==hi else -1) else 0
            parts.append(f'<path data-interior-door="{d["id"]}" d="M {b[0]} {-b[1]} A {d["widthFt"]} {d["widthFt"]} 0 0 {sw} {c[0]} {-c[1]}" fill="none" stroke="#82664d" stroke-width=".08"/>')
            parts.append(line(a,c,'stroke="#82664d" stroke-width=".12"'))
    for o in f['fixtures']:
        x,y,X,Y=o['rect'];typ=o['type'];W=X-x;H=Y-y
        w,d=axes(o)
        def b(r,fill,attrs=''):
            parts.append(poly([to_world(o,u,v) for u,v in r],
                              f'fill="{fill}" stroke="#84756c" stroke-width=".058" {attrs}'))
        def edge(a,b,style='stroke="#948679" stroke-width=".062"'):
            parts.append(line(to_world(o,*a),to_world(o,*b),style))
        color='#eddbbe' if typ in ('cabinet','island','vanity','shelf','table') else '#ded8c4' if typ in ('sofa','bed') else '#fffdf6'
        attr=f'data-fixture="{o["id"]}"'
        if typ=='tub':
            outside,inside=tub_rings(o)
            b(outside,'#f5f1e7',attr)
            b(inside,'#f4fbfb')
            b(oval(w*.5,d*.78,.048,.048,n=12),'#84756c')
        elif typ=='wc':
            b(oval(w*.50,d*.39,w*.48,d*.39),'#fffdf7',attr)
            b(oval(w*.50,d*.39,w*.34,d*.28),'#edf5f3')
            b(local_rect(0,w,d*.72,d),'#fffdf7')
        elif typ=='fireplace':
            b(local_rect(0,w,0,d),'#ded6ca',attr)
            b(local_rect(.07*w,.93*w,.30*d,d),'#a79989')
            b(local_rect(.20*w,.80*w,.30*d,d*.83),'#544945')
        elif typ=='sink':
            if o.get('form')=='utility-stand':
                b(local_rect(0,w,0,d),'#fffdf7',attr)
                attr=''
            for l,(a,A,q,Q) in enumerate(basin_rects(o)):
                b(oval((a+A)/2,(q+Q)/2,(A-a)*.48,(Q-q)*.48),'#edf5f3',attr if l==0 else '')
                b(oval((a+A)/2,(q+Q)/2,.052,.052,n=12),'#928775')
        elif o.get('form')=='curved-peninsula':
            b(peninsula_outline(o),color,attr+' data-traced-profile="curved-peninsula"')
        elif typ=='shower' and o.get('form')=='clipped-shower':
            b(shower_outline(o),color,attr+' data-traced-profile="clipped-shower"')
        elif typ=='stool':
            rr=min(w,d)*.48
            b(oval(w*.5,d*.5,rr,rr),'#e3cba6',attr)
        else:
            b(local_rect(0,w,0,d),color,attr)
        if typ=='vanity':
            for a,A,q,Q in basin_rects(o):
                b(oval((a+A)/2,(q+Q)/2,(A-a)*.48,(Q-q)*.48),'#edf5f3')
                b(oval((a+A)/2,Q+.07,.045,.045,n=12),'#857767')
        elif typ in ('cabinet','island') and o.get('form')!='curved-peninsula':
            n=max(1,math.ceil(w/2.20))
            for i in range(1,n):
                edge((w*i/n,0),(w*i/n,d*.17))
            edge((0,d*.14),(w,d*.14))
        elif typ=='shelf':
            for t in (.08,.72):
                edge((0,d*t),(w,d*t))
            if o.get('form')!='pantry':
                edge((.06,d*.48),(w-.06,d*.48),'stroke="#887a70" stroke-dasharray=".15 .09" stroke-width=".07"')
        elif typ in ('washer','dryer'):
            b(oval(w/2,d/2,w*.34,d*.31),'#e9efed')
            edge((w*.1,d*.89),(w*.9,d*.89))
        elif typ=='range':
            for a in (.30,.70):
                for b in (.29,.72):
                    parts.append(f'<circle cx="{x+W*a}" cy="{-y-H*b}" r="{min(W,H)*.13}" fill="none" stroke="#786e64" stroke-width=".10"/>')
        elif typ=='shower':
            if o.get('form')=='clipped-shower':
                shape=shower_outline(o)
                edge(shape[-1],shape[0],'stroke="#5a8c91" stroke-width=".11"')
                pos=(shape[0][0]*.81,shape[-1][1]*.19)
                b(oval(*pos,.048,.048,n=12),'#787d77')
            else:
                edge((0,.05),(w,.05),'stroke="#5a8c91" stroke-width=".11"')
                edge((w*.3,.16),(w*.3,.33))
            b(oval(w*.55,d*.52,.115,.115,n=12),'#d9e5e3')
            b(oval(w*.55,d*.52,.035,.035,n=12),'#87827b')
        elif typ=='bed':
            for t in (.07,.54):
                parts.append(f'<rect x="{x+W*t}" y="{-Y+H*.06}" width="{W*.39}" height="{H*.19}" rx=".13" fill="#fffaf0" stroke="#786e64" stroke-width=".06"/>')
            parts.append(line((x,y+H*.69),(X,y+H*.69),'stroke="#a09179" stroke-width=".09"'))
        elif typ=='sofa':
            parts.append(f'<rect x="{x+W*.13}" y="{-Y+H*.16}" width="{W*.74}" height="{H*.64}" rx=".13" fill="none" stroke="#786e64" stroke-width=".07"/>')
    v=stair['upperVoidFt']
    if story==1:
        parts.append(poly(ring_rect(v),'fill="#fbf8f3" stroke="#4b696e" stroke-width=".11" stroke-dasharray=".35 .18" data-stair-void="main"'))
    for t in stair['treads']:
        parts.append(poly(t['ring'],f'data-tread="{t["id"]}" fill="#e6cfb1" stroke="#836447" stroke-width=".09"'))
    a,b=stair['direction']
    parts.append(line(a,b,'stroke="#334c4d" stroke-width=".13" stroke-dasharray=".4 .14"'))
    origin,target=(a,b) if story==0 else (b,a)
    span=math.dist(origin,target)
    ux,uy=(target[0]-origin[0])/span,(target[1]-origin[1])/span
    parts.append(poly([target,(target[0]-ux*.55-uy*.23,target[1]-uy*.55+ux*.23),
                      (target[0]-ux*.55+uy*.23,target[1]-uy*.55-ux*.23)],'fill="#334c4d"'))
    parts.append(text(*origin,'UP' if story==0 else 'DOWN',.57,'fill="#334c4d"'))
    if story==1:
        for a,b in stair['guards']:
            parts.append(line(a,b,'stroke="#344f52" stroke-width=".18" data-guard="main"'))
    for room in f['rooms'].values():
        x,y,X,Y=bounds(room['ring']);cx,cy=(x+X)/2,(y+Y)/2
        if room['id']==f['arrival'] and in_rect((cx,cy),v):
            cx=max(x+.8,v[2]+.7)
        precision='' if 'finished wall' in room['dimensionEvidence'] or 'sourcePrintedInches' in room else ' approx.'
        w,h=room['dimensionsFt']
        name={'Water closet':'W.C.'}.get(room['name'],room['name'])
        dims=f'{feet(w)} × {feet(h)}{precision}'
        title_size=max(.42,min(.67,(X-x-.25)/(.57*len(name))))
        dim_size=max(.36,min(.54,(X-x-.25)/(.51*len(dims))))
        half=max(len(name)*title_size*.27,len(dims)*dim_size*.24)
        # Search near center for a room label that doesn't cover a fixture.
        forbidden=[item['rect'] for item in f['fixtures'] if item['room']==room['id']]
        if story==1:
            forbidden.append(v)
        def quality(pt):
            a,b=pt
            corners=[(a-hh,b-zz) for hh in (-half,half) for zz in (-.34,.90)]
            obstruction=sum(max(0,min(a+half,A)-max(a-half,l))*max(0,min(b+.34,B)-max(b-.90,k))
                            for l,k,A,B in forbidden)
            return 30*sum(not in_ring(p,room['ring']) for p in corners)+4*obstruction+math.dist((cx,cy),pt)*.40
        candidates=[(x+(X-x)*a/12,y+(Y-y)*b/12) for a in range(2,11) for b in range(2,11)]
        cx,cy=min([(cx,cy),*candidates],key=quality)
        parts.append(text(cx,cy,name,title_size,'font-weight="bold" paint-order="stroke" stroke="#fffdf8" stroke-width=".15"'))
        parts.append(text(cx,cy-.70,dims,dim_size,'fill="#594a40" paint-order="stroke" stroke="#fffdf8" stroke-width=".14"'))
    return parts
