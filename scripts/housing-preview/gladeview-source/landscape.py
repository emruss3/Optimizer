"""Source-view landscape calibration, separate from the registered house."""

from math import sin


def smooth(a, b, x):
    t = min(1, max(0, (x-a)/(b-a)))
    return t*t*(3-2*t)


def grade(x, y):
    """Render grade in meters. The drive retains its independently fitted slab."""
    east = smooth(5.77, 11.65, x)
    west = 1-smooth(-2.4, -.2, x)
    # The reference shows about one course of exposed base at the right.
    # Keep this a shallow fall across the frontage, not a step or retaining wall.
    front = smooth(-14.0, -1.7, y)
    roll = .014*sin(.77*x+.38*y)*sin(.59*y)*smooth(6.0, 9.5, x)
    return -.043-.186*east*(.68+.32*front)-.042*west+roll


def fall_direction(camera, marks, plane_ft=-.76):
    """Infer sun azimuth from the visible direction of the east shadow edge.

    One view does not establish the solar elevation. Keep an assumed 66-degree
    sun angle and fit the ground-plane bearing from the annotated edge.
    """
    a, b = (camera.at(uv, 2, plane_ft) for uv in marks)
    dx, dy = b[0]-a[0], b[1]-a[1]
    length = (dx*dx+dy*dy)**.5
    if length < 1:
        raise ValueError('Lawn shadow marks are too close to fit a bearing')
    return (.445*dx/length, .445*dy/length, -1.0)
