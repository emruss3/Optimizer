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
