"""Exact offset joins from two plan wall axes, with the face station preserved."""
import math


def unit(a,b):
    size=math.dist(a,b)
    return ((b[0]-a[0])/size,(b[1]-a[1])/size)


def outward(u,cw):
    return (-u[1],u[0]) if cw else (u[1],-u[0])


def miter_slopes(ring,idx):
    """Return tangent offset per foot of normal offset at both plan corners."""
    n=len(ring)
    cw=sum(x*Y-y*X for (x,y),(X,Y) in zip(ring,ring[1:]+ring[:1]))<0
    u=unit(ring[idx],ring[(idx+1)%n])
    no=outward(u,cw)
    slope=[]
    for q in ((idx-1)%n,(idx+1)%n):
        na=outward(unit(ring[q],ring[(q+1)%n]),cw)
        c=na[0]*u[0]+na[1]*u[1]
        if abs(c)<1e-7:
            slope.append(0.)
        else:
            slope.append((1-na[0]*no[0]-na[1]*no[1])/c)
    return slope
