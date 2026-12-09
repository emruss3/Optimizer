"""Nested frame / sash / pane geometry in model feet for catalog openings."""


def double_hung_layout(bounds, units):
    """Return physical frames and 2-over-2 glass panes for each double-hung unit.

    Both sash frames are modeled as separate sets of rails and stiles. A paired
    opening has a center mull between complete units rather than extra grilles.
    Bounds are x1, x2, wall station, sill, header.
    """
    x,X,y,z,Z=bounds
    if units not in (1,2) or X-x<1.3*units or Z-z<2.2:
        raise ValueError(('invalid double-hung opening',bounds,units))
    frame=.13
    middle_gap=.14 if units==2 else 0.
    opening=(X-x-2*frame-middle_gap)/units
    frames=[];panes=[];sashes=[]
    def rect(a,b,c,d,depth,span):
        return a,depth,c,b,depth+span,d
    def surround(prefix,a,b,c,d,depth,w=.075):
        frames.extend((prefix+' '+name,rect(*r,depth,.145)) for name,r in (
            ('left stile',(a,a+w,c,d)),('right stile',(b-w,b,c,d)),
            ('bottom rail',(a+w,b-w,c,c+w)),('top rail',(a+w,b-w,d-w,d))))
    surround('outer frame',x,X,z,Z,y+.053,frame)
    if units==2:
        m=(x+X)/2
        frames.append(('unit coupling mullion',rect(m-middle_gap/2,m+middle_gap/2,z+frame,Z-frame,y+.054,.17)))
    for u in range(units):
        a=x+frame+u*(opening+middle_gap)
        b=a+opening
        lo=z+frame;hi=Z-frame;c=(lo+hi)/2
        for s,(low,high,depth) in enumerate(((lo,c-.013,y+.082),(c+.013,hi,y+.137)),1):
            label=f'unit-{u+1} sash-{s}'
            sashes.append(label)
            sw=.078
            surround(label,a,b,low,high,depth,sw)
            q=(a+b)/2;h=(low+high)/2
            w=.024
            frames.extend(((label+' center muntin',rect(q-w,q+w,low+sw,high-sw,depth+.015,.119)),
                           (label+' cross muntin',rect(a+sw,b-sw,h-w,h+w,depth+.015,.119))))
            for i,(l,r) in enumerate(((a+sw,q-w),(q+w,b-sw)),1):
                for j,(d,T) in enumerate(((low+sw,h-w),(h+w,high-sw)),1):
                    panes.append((f'{label} pane-{i}-{j}',label,rect(l,r,d,T,depth+.073,.034)))
    return frames,panes,sashes
