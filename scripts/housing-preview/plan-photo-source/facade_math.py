"""Small reusable façade profiles computed without a catalog mesh."""
import math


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
