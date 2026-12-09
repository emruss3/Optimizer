"""Plan-space roof visibility and bearing evidence in feet.

Each roof face is a convex linear height field. This clips cosmetic trim,
not structural solids. It also records interior plane crossings for the
next flashing/valley pass.
"""
EPS=1e-7


def plane(points):
    (ax,ay,az),(bx,by,bz),(cx,cy,cz)=points[:3]
    ux,uy,uz=bx-ax,by-ay,bz-az
    vx,vy,vz=cx-ax,cy-ay,cz-az
    det=ux*vy-uy*vx
    if abs(det)<EPS:
        raise ValueError('Roof face must have a nonzero plan area')
    a,b=(uz*vy-uy*vz)/det,(ux*vz-uz*vx)/det
    return a,b,az-a*ax-b*ay


def interp(a,b,t):
    return tuple(x+(y-x)*t for x,y in zip(a,b))


def eval_plane(f,p):
    return f[0]*p[0]+f[1]*p[1]+f[2]


def patch(name,story,points):
    polygon=[p[:2] for p in points]
    area=sum(x*Y-y*X for (x,y),(X,Y) in zip(polygon,polygon[1:]+polygon[:1]))
    if area<0:
        polygon.reverse()
    return {'roof':name,'story':story,'xy':polygon,'plane':plane(points)}


def halfplanes(polygon):
    for (x,y),(X,Y) in zip(polygon,polygon[1:]+polygon[:1]):
        yield y-Y,X-x,(Y-y)*x-(X-x)*y


def segment_clip(a,b,planes):
    lo,hi=0.,1.
    for f in planes:
        u,v=eval_plane(f,a),eval_plane(f,b)
        if max(u,v)<-EPS:
            return None
        if min(u,v)<0 and abs(v-u)>EPS:
            t=-u/(v-u)
            if u<0:
                lo=max(lo,t)
            else:
                hi=min(hi,t)
        if hi-lo<EPS:
            return None
    return lo,hi


def exposed_intervals(name, story, edge, patches, min_clear=.14):
    """Remove same-story trim only where another roof is physically above it."""
    a,b=edge
    covered=[]
    for p in patches:
        if p['roof']==name or p['story']!=story:
            continue
        overlap=segment_clip(a,b,halfplanes(p['xy']))
        if not overlap:
            continue
        lo,hi=overlap
        h0=eval_plane(p['plane'],a)-a[2]-min_clear
        h1=eval_plane(p['plane'],b)-b[2]-min_clear
        if max(h0,h1)<0:
            continue
        if min(h0,h1)<0:
            t=-h0/(h1-h0)
            if h0<0:
                lo=max(lo,t)
            else:
                hi=min(hi,t)
        if hi-lo>EPS:
            covered.append((lo,hi))
    runs=[]; cursor=0.
    for lo,hi in sorted(covered):
        if lo>cursor+EPS:
            runs.append((cursor,lo))
        cursor=max(hi,cursor)
    if cursor<1.-EPS:
        runs.append((cursor,1.))
    return runs


def crossing(a,b):
    """Return the line shared by two overlapping top planes, not edge touch."""
    slope=[i-j for i,j in zip(a['plane'],b['plane'])]
    x,y,z=slope
    scale=x*x+y*y
    if scale<EPS:
        return None
    # Subtract numerical edge contacts by clipping to the true overlap.
    o=(-x*z/scale,-y*z/scale)
    ox,oy=o
    length=max(1.,max(abs(p[0]-ox)+abs(p[1]-oy) for p in a['xy']+b['xy']))
    v=(-y/(scale**.5)*length,x/(scale**.5)*length)
    ends=((ox-v[0],oy-v[1]),(ox+v[0],oy+v[1]))
    limit=segment_clip(*ends,[*halfplanes(a['xy']),*halfplanes(b['xy'])])
    if not limit:
        return None
    l,r=[interp(*ends,t) for t in limit]
    mid=interp(l,r,.5)
    if min(eval_plane(f,mid) for f in [*halfplanes(a['xy']),*halfplanes(b['xy'])])<1e-5:
        return None
    return [(*p,eval_plane(a['plane'],p)) for p in (l,r)]


def clean(poly):
    result=[]
    for pt in poly:
        if not result or max(abs(a-b) for a,b in zip(result[-1],pt))>EPS:
            result.append(tuple(pt))
    if result and max(abs(a-b) for a,b in zip(result[0],result[-1]))<=EPS:
        result.pop()
    return result if len(result)>2 else []


def area(poly):
    return abs(sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(poly,poly[1:]+poly[:1])))/2


def split_polygon(poly, f):
    ok=[]; no=[]
    for a,b in zip(poly,poly[1:]+poly[:1]):
        x,y=eval_plane(f,a),eval_plane(f,b)
        if x>=-EPS: ok.append(a)
        if x<=EPS: no.append(a)
        if (x<-EPS and y>EPS) or (x>EPS and y<-EPS):
            p=interp(a,b,x/(x-y))
            ok.append(p); no.append(p)
    return clean(ok),clean(no)


def subtract_convex(poly, planes):
    """Partition a convex polygon outside the intersection of halfplanes."""
    if not poly:
        return []
    # No meaningful interior intersection. Avoid introducing split points.
    overlap=poly
    for f in planes:
        overlap=split_polygon(overlap,f)[0] if overlap else []
        if area(overlap)<1e-8:
            return [poly]
    outside=[]
    for f in planes:
        if min(eval_plane(f,p) for p in poly)>=-EPS:
            continue
        poly,no=split_polygon(poly,f)
        if area(no)>1e-8:
            outside.append(no)
        if not poly:
            break
    return outside


def exposed_faces(patches):
    """Keep only the highest plane in each story's overlap, with a stable tie."""
    answer=[]
    for i,p in enumerate(patches):
        polys=[p['xy']]
        for j,q in enumerate(patches):
            if i==j or q['roof']==p['roof'] or q['story']!=p['story']:
                continue
            d=[a-b for a,b in zip(q['plane'],p['plane'])]
            if max(abs(n) for n in d)<EPS:
                if j>i:
                    continue
                conditions=list(halfplanes(q['xy']))
            else:
                conditions=[*halfplanes(q['xy']),d]
            polys=[f for poly in polys for f in subtract_convex(poly,conditions)]
        answer.append([[(x,y,eval_plane(p['plane'],(x,y))) for x,y in poly] for poly in polys])
    return answer


def watertight_skin(polys,thickness=.12):
    """Weld split edges, triangulate each convex patch, and close cut ends."""
    import math
    polys=[clean([tuple(round(x,5) for x in p) for p in poly]) for poly in polys]
    polys=[p for p in polys if area(p)>1e-7]
    points=sorted(set(pt for poly in polys for pt in poly))
    if not points:
        raise ValueError('Roof fully occluded by another surface')
    def dot(a,b):
        return sum(x*y for x,y in zip(a,b))
    def sub(a,b):
        return [x-y for x,y in zip(a,b)]
    ids={p:i for i,p in enumerate(points)}
    verts=list(points)
    top=[]; edge_use={}
    for poly in polys:
        row=[]
        for a,b in zip(poly,poly[1:]+poly[:1]):
            ab=sub(b,a);L=dot(ab,ab)
            assert L>1e-10
            mids=[]
            for p in points:
                sc=dot(sub(p,a),ab)/L
                if 1e-5<sc<1-1e-5 and math.dist(interp(a,b,sc),p)<=2.8e-5:
                    mids.append((sc,p))
            row.extend([ids[a],*(ids[p] for _,p in sorted(mids))])
        mid=len(verts)
        verts.append(tuple(sum(points[q][i] for q in row)/len(row) for i in range(3)))
        for u,v in zip(row,row[1:]+row[:1]):
            top.append((u,v,mid))
            edge_use.setdefault(tuple(sorted((u,v))),[]).append((u,v))
    sides=[];N=len(verts)
    for pairs in edge_use.values():
        if len(pairs)==1:
            a,b=pairs[0];sides.append((b,a,a+N,b+N))
        elif len(pairs)!=2 or pairs[0]!=pairs[1][::-1]:
            raise ValueError('Overlapping or unwelded roof plane edge')
    return (verts+[(x,y,z-thickness) for x,y,z in verts],
            top+[tuple(N+i for i in f[::-1]) for f in top]+sides)


def visible_join(a,b,patches):
    """Return exposed crossing subsegments and classify draining valleys."""
    import math
    line=crossing(a,b)
    if not line:
        return []
    p,q=line
    keep=exposed_intervals(a['roof'],a['story'],line,[z for z in patches if z is not b],min_clear=2e-5)
    # Across the max-plane crease, slopes must fall toward it from both sides.
    dx,dy=a['plane'][0]-b['plane'][0],a['plane'][1]-b['plane'][1]
    L=math.hypot(dx,dy)
    nx,ny=dx/L,dy/L
    drains=(a['plane'][0]*nx+a['plane'][1]*ny>.015
            and b['plane'][0]*nx+b['plane'][1]*ny<-.015)
    return [(interp(p,q,u),interp(p,q,v),(nx,ny), 'valley' if drains else 'roof-plane-handoff')
            for u,v in keep if (v-u)*math.dist(p,q)>.12]
