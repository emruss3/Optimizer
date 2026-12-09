"""Planar roof overlay by signed-height clipping, in model feet."""
EPS=1e-7


def area(poly):
    return abs(sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(poly,poly[1:]+poly[:1])))/2


def split(poly, rule):
    """Return positive and negative polygons, interpolating on the original plane."""
    positive,negative=[],[]
    for a,b in zip(poly,poly[1:]+poly[:1]):
        u,v=rule(a),rule(b)
        if u>=-EPS:positive.append(a)
        if u<= EPS:negative.append(a)
        if (u>EPS and v<-EPS) or (u<-EPS and v>EPS):
            t=u/(u-v)
            hit=tuple(x+t*(y-x) for x,y in zip(a,b))
            positive.append(hit);negative.append(hit)
    return positive,negative


def cover(poly, rules):
    """Separate parts left visible on the old roof from the replaced region."""
    outside=[]
    for rule in rules:
        poly,rest=split(poly,rule)
        if len(rest)>=3 and area(rest)>EPS:outside.append(rest)
        if len(poly)<3 or area(poly)<=EPS:return outside,[]
    return outside,poly


def peak_rules(spec, sign):
    def height(p):
        x,y,_=p
        return spec['peakZ']-spec['fallPerFt']*(y-spec['frontY'])-spec['pitch']*sign*(x-spec['ridgeX'])
    return height,[lambda p:p[1]-spec['frontY'],lambda p:sign*(p[0]-spec['ridgeX']),lambda p:height(p)-p[2]]
