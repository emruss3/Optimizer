"""Parametric interior assemblies shared by model exchange, plans and fit-out checks.

Approach is the side facing usable room space. Local (u, v) run along the
front and toward the back. All dimensions are feet. Geometry stays inside the
reviewed source footprint, except assigned fitting heights above a worktop.
"""
from math import ceil, cos, pi, sin

SURFACES = {'porcelain':'#faf9f4', 'quartz':'#f8f4ea', 'casework':'#c9aa85',
            'panel':'#bb9870', 'floorMetal':'#858688', 'metal':'#9e9f9d',
            'water':'#e3efee', 'firebox':'#443c37', 'hearth':'#cfc6b9',
            'tile':'#e5ece8', 'showerGlass':'#def0ee'}

def axes(obj):
    x,y,X,Y=obj['rect']
    return (X-x,Y-y) if obj['approach'] in ('S','N') else (Y-y,X-x)


def to_world(obj,u,v):
    x,y,X,Y=obj['rect']
    return {'S':(x+u,y+v),'N':(X-u,Y-v),'W':(x+v,Y-u),'E':(X-v,y+u)}[obj['approach']]


def to_local(obj,x,y):
    a,b,A,B=obj['rect']
    return {'S':(x-a,y-b),'N':(A-x,B-y),'W':(B-y,x-a),'E':(y-b,A-x)}[obj['approach']]


def oval(cx,cy,rx,ry,angle=0,n=24):
    c,s=cos(angle),sin(angle)
    return [(cx+rx*cos(t)*c-ry*sin(t)*s, cy+rx*cos(t)*s+ry*sin(t)*c)
            for t in (2*pi*i/n for i in range(n))]


def rect(x,X,y,Y):
    return [(x,y),(X,y),(X,Y),(x,Y)]


def rounded(x,X,y,Y,r):
    r=min(r,(X-x)/2-.0001,(Y-y)/2-.0001)
    return [(cx+r*cos(t),cy+r*sin(t))
            for k,(cx,cy) in enumerate(((X-r,y+r),(X-r,Y-r),(x+r,Y-r),(x+r,y+r)))
            for t in (-pi/2+(k+i/4)*pi/2 for i in range(5))]


def basin_rects(o):
    w,d=axes(o)
    if o['type']=='sink':
        n=o.get('basins',1)
        return [((i+.065)*w/n,(i+.935)*w/n,.06*d,.79*d) for i in range(n)]
    count=o.get('basins',1)
    span=min(1.48,w/(count+.36))
    return [(w*(i+.5)/count-span/2,w*(i+.5)/count+span/2,.13*d,.74*d) for i in range(count)]


def cutouts(o, by_id):
    if o['type']=='vanity':
        return basin_rects(o)
    cuts=[]
    for key in o.get('insets',[]):
        sink=by_id[key]
        for x,X,y,Y in basin_rects(sink):
            coords=[to_local(o,*to_world(sink,u,v)) for u,v in rect(x,X,y,Y)]
            p,q=zip(*coords)
            cuts.append((min(p),max(p),min(q),max(q)))
    return cuts


def tub_rings(o):
    w,d=axes(o)
    if o.get('form')=='diagonal-tub':
        # The reviewed footprint is the outline of the corner surround.
        outer=[(0,0),(w*.39,0),(w,d*.66),(w,d),(w*.64,d),(0,d*.34)]
        return outer,[(w*(.5+x),d*(.5+y)) for x,y in oval(0,0,.49,.225,.74)]
    return rect(0,w,0,d),rounded(.11*w,.89*w,.085*d,.94*d,min(w,d)*.27)


def components(o, by_id):
    """Yield (part, material, [(polygon, z), ...]); sections create a capped loft."""
    w,d=axes(o);t=o['type'];h=o['heightFt']
    result=[]
    def loft(name,mat,*sections):
        assert len({len(r) for r,z in sections})==1 and all(len(r)>=3 for r,z in sections), name
        result.append((name,mat,sections))
    def prism(name,mat,r,z,Z):
        if Z-z>.0001:
            loft(name,mat,(r,z),(r,Z))
    def box(name,mat,x,X,y,Y,z,Z):
        if X-x>.0001 and Y-y>.0001:
            prism(name,mat,rect(x,X,y,Y),z,Z)
    def roundstack(name,mat,*stations):
        loft(name,mat,*[(oval(x,y,rx,ry),z) for x,y,rx,ry,z in stations])
    def worktop(cuts):
        # Every cut is a real worktop opening, not a blue decal on a solid box.
        xs=sorted({0,w,*[v for x,X,y,Y in cuts for v in (x,X)]})
        ys=sorted({0,d,*[v for x,X,y,Y in cuts for v in (y,Y)]})
        for i,(x,X) in enumerate(zip(xs,xs[1:])):
            for k,(y,Y) in enumerate(zip(ys,ys[1:])):
                if not any(a<(x+X)/2<A and b<(y+Y)/2<B for a,A,b,B in cuts):
                    box(f'worktop-{i}-{k}','quartz',x,X,y,Y,h-.115,h)
    def basin(k,cut,Z,mat='porcelain'):
        x,X,y,Y=cut
        cx=(x+X)/2; cy=(y+Y)/2; a=(X-x)/2; b=(Y-y)/2
        # Project the same radial stations to the rectangular countertop cut.
        # This fills the counter corners without placing any face over the bowl.
        r=[]
        for i in range(24):
            q=2*pi*i/24; k0=max(abs(cos(q)),abs(sin(q)))
            r.append((cx+a*cos(q)/k0,cy+b*sin(q)/k0))
        loft(f'basin-{k}',mat,(oval(cx,cy,a*.56,b*.53),Z-.36),
             (r,Z+.012),(oval(cx,cy,a*.84,b*.85),Z+.026),
             (oval(cx,cy,a*.55,b*.53),Z-.29))
        roundstack(f'drain-{k}','metal',(cx,cy,.061,.061,Z-.29),(cx,cy,.061,.061,Z-.268))
        v=min(d-.06,Y+min(.10,(d-Y)*.55))
        r=min(.047,(d-v)*.70,v*.70)
        roundstack(f'faucet-{k}','metal',(cx,v,r,r,Z),(cx,v,r,r,Z+.40))
        box(f'spout-{k}','metal',cx-.032,cx+.032,max(Y-.13,cy),v,Z+.34,Z+.40)
    if t in ('cabinet','island','vanity'):
        toe=min(.17,d*.16)
        cuts=cutouts(o,by_id)
        box('plinth','panel',.03,w-.03,toe,d-.025,0,.35)
        box('case','casework',.026,w-.026,.085,d-.022,.35,h-.47 if cuts else h-.115)
        if cuts:
            box('upper-back','casework',.026,w-.026,d-.055,d,.35,h-.115)
        n=max(1,ceil(w/2.20))
        for i in range(n):
            x,X=w*i/n+.024,w*(i+1)/n-.024
            for k,(z,Z) in enumerate(((.37,h-.64),(h-.62,h-.15))):
                box(f'front-{i}-{k}','panel',x,X,.025,.098,z,Z)
                box(f'panel-{i}-{k}','casework',x+.085,X-.085,0,.027,z+.07,Z-.07)
                cx=(x+X)/2
                box(f'pull-{i}-{k}','metal',cx-.11,cx+.11,0,.025,Z-.14,Z-.09)
        worktop(cuts)
        if t=='vanity':
            for k,cut in enumerate(cuts):
                basin(k,cut,h)
    elif t=='sink':
        for k,cut in enumerate(basin_rects(o)):
            basin(k,cut,h,'metal' if o.get('host') else 'porcelain')
    elif t=='wc':
        cx=w/2
        roundstack('pedestal','porcelain',(cx,d*.38,w*.30,d*.28,0),(cx,d*.39,w*.25,d*.25,.62),
                   (cx,d*.39,w*.44,d*.39,1.14))
        roundstack('bowl','porcelain',(cx,d*.39,w*.42,d*.387,1.12),
          (cx,d*.39,w*.48,d*.39,1.43),(cx,d*.39,w*.366,d*.31,1.46),
          (cx,d*.39,w*.27,d*.23,1.18))
        roundstack('trap-water','water',(cx,d*.39,w*.20,d*.17,1.22),(cx,d*.39,w*.20,d*.17,1.237))
        prism('cistern','porcelain',rounded(0,w,d*.72,d,.09),.91,2.39)
        prism('cistern-lid','porcelain',rounded(.02,w-.02,d*.715,d-.014,.09),2.39,2.44)
    elif t=='tub':
        outer,inner=tub_rings(o)
        if o.get('form')=='diagonal-tub':
            prism('corner-apron','quartz',outer,0,h-.36)
            # Use a full-depth recess with concentric 24-segment porcelain rings.
            center=(w/2,d/2);R=min(w,d)
        else:
            center=(w/2,d/2);R=min(w,d)
            # Perimeter of an alcove tub at rim height: compatible rounded stations.
            outer=rounded(0,w,0,d,.09)
        def scale(r,f):
            return [(center[0]+(x-center[0])*f,center[1]+(y-center[1])*f) for x,y in r]
        if len(outer)!=len(inner):
            outer=scale(inner,1.17)
        loft('apron-and-basin','porcelain',(outer,0),(outer,h),(inner,h),(scale(inner,.79),.29))
        p=(center[0], min(d-.12,d*.84))
        roundstack('tub-spout','metal',(*p,R*.028,R*.022,h-.04),(*p,R*.028,R*.022,h+.12))
    elif t=='shower':
        box('pan','tile',0,w,0,d,0,.085)
        box('threshold','quartz',0,w,0,min(.10,d),.085,.20)
        box('wall-tile-back','tile',0,w,d-.027,d,.085,h)
        box('wall-tile-return','tile',0,.028,0,d-.027,.085,h)
        for k, (x,X) in enumerate(((.026,w*.30),(w*.30+.022,w-.024))):
            box(f'glass-{k}','showerGlass',x,X,.039,.062,.20,h-.12)
        box('latch','metal',w*.32,w*.35,0,.105,2.88,3.23)
        roundstack('drain','metal',(w*.55,d*.52,.10,.10,.086),(w*.55,d*.52,.10,.10,.098))
        roundstack('head','metal',(w*.53,d-.30,.11,.11,h-.51),(w*.53,d-.30,.11,.11,h-.46))
        box('head-arm','metal',w*.53-.028,w*.53+.028,d-.34,d,h-.49,h-.435)
    elif t=='shelf':
        style=o.get('form','hanging')
        for i,z in enumerate((.24,1.60,2.96,4.33,5.70) if style=='pantry' else (5.70,)):
            box(f'shelf-{i}','casework',0,w,0,d,z,z+.08)
        box('side-left','panel',0,.055,0,d,0,5.78)
        box('side-right','panel',w-.055,w,0,d,0,5.78)
        if style!='pantry':
            box('hanging-rod','metal',.045,w-.045,d*.48-.020,d*.48+.020,5.44,5.48)
            box('wall-ledger','panel',0,w,d-.06,d,5.53,5.70)
    elif t=='fireplace':
        box('hearth-slab','hearth',0,w,0,d,0,.115)
        # A real, open firebox: lintel, jambs and rear liner, no front face.
        v=.30*d
        box('left-jamb','hearth',.07*w,.20*w,v,d,.115,3.02)
        box('right-jamb','hearth',.80*w,.93*w,v,d,.115,3.02)
        box('back-liner','firebox',.20*w,.80*w,d*.83,d,.115,2.25)
        box('lintel','hearth',.20*w,.80*w,v,d,2.22,3.02)
        box('mantel','panel',0,w,max(0,v-.13),d,3.02,3.15)
        box('chimney-breast','hearth',.07*w,.93*w,v+.06,d,3.15,h)
    elif t=='range':
        box('oven-case','floorMetal',0,w,0,d,0,h-.09)
        box('oven-door','firebox',.06*w,.94*w,0,.03,.44,h-.49)
        box('oven-pull','metal',w*.14,w*.86,0,.075,h-.59,h-.52)
        box('hob','firebox',0,w,0,d,h-.09,h)
        for i,a in enumerate((.29,.71)):
            for j,b in enumerate((.26,.68)):
                rr=min(w,d)*.15
                roundstack(f'burner-{i}-{j}','metal',(w*a,d*b,rr,rr,h),(w*a,d*b,rr,rr,h+.018))
    else:
        return []
    return result
