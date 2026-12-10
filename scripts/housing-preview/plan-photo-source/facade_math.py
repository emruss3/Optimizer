"""Small reusable façade profiles computed without a catalog mesh."""
import math


def sash_layout(width, height, patterns):
    """Plan-hosted lights, with outer casing and a wider joint between sashes."""
    if not patterns or any(len(p)!=2 or not all(isinstance(x,int) and 1<=x<=12 for x in p) for p in patterns):
        raise ValueError('A sash needs a positive column and row count')
    border, joint, bar = .11, .14, .045
    sash = (width-2*border-(len(patterns)-1)*joint)/len(patterns)
    if sash<=.20 or height<=.30:
        raise ValueError('Window is too small for its source sash assembly')
    lights=[]
    for index,(cols,rows) in enumerate(patterns):
        x=border+index*(sash+joint)
        dx=sash/cols
        dz=(height-2*border)/rows
        if min(dx,dz)<=bar*2:
            raise ValueError('A source pane is smaller than its glazing bar')
        for col in range(cols):
            for row in range(rows):
                lights.append((index,col,row,x+col*dx+bar/2,x+(col+1)*dx-bar/2,
                               border+row*dz+bar/2,border+(row+1)*dz-bar/2))
    return lights


def rake_height(x, points):
    for (a,h),(b,H) in zip(points,points[1:]):
        if a-1e-7<=x<=b+1e-7:
            return h+(H-h)*max(0,min(1,(x-a)/(b-a)))
    raise ValueError('Rake station is not under the roof')


def segmental_arch(center, clear_width, spring, crown, pieces=17):
    """Return soffit segments for a shallow arch above a rectangular opening."""
    if not (clear_width>0 and 0 < crown-spring <= clear_width/2 and pieces>=3):
        raise ValueError('Invalid segmental arch proportions')
    half=clear_width/2
    sag=crown-spring
    radius=(half*half+sag*sag)/(2*sag)
    cz=crown-radius
    return [(center+x,cz+math.sqrt(radius*radius-x*x))
            for x in (i*2*half/pieces-half for i in range(pieces+1))]
