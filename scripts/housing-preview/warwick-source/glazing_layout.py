"""Compile observed sash and divided-light schedules into pane and frame rectangles."""
def layout(station,span,sill,height,pattern):
    """Returns pane rectangles in wall-local feet and the cover bars.

    Glass overlaps halfway under the muntins but clear pane edges remain separate.
    No pane straddles a cover bar. Bands are bottom to top.
    """
    panes=[];bars=[]
    for bi,band in enumerate(pattern['bands']):
        low=sill+band['low']*height;high=sill+band['high']*height
        if bi:
            bars.append(('transom',station,station+span,low-.056,low+.056))
        if band.get('solid'):
            bars.append(('solid',station,station+span,low,high))
            continue
        units=band['sashes'];cols=band['litesAcross'];rows=band['litesHigh']
        levels=[0,*band.get('rowBreaks',[k/rows for k in range(1,rows)]),1]
        if len(levels)!=rows+1 or any(b<=a for a,b in zip(levels,levels[1:])):
            raise ValueError('The measured glazing rows must increase from sill to head')
        weights=band.get('sashShares',[1]*units)
        total=sum(weights);edge=station
        for sash,weight in enumerate(weights):
            w=span*weight/total
            if sash:
                d=pattern['meetingStileFt']/2
                bars.append(('meeting-stile',edge-d,edge+d,low,high))
            for col in range(1,cols):
                q=edge+w*col/cols;r=pattern['muntinFt']/2
                bars.append(('muntin',q-r,q+r,low,high))
            for row in range(1,rows):
                z=low+(high-low)*levels[row];r=pattern['muntinFt']/2
                bars.append(('rail',edge,edge+w,z-r,z+r))
            for col in range(cols):
                q,Q=edge+w*col/cols,edge+w*(col+1)/cols
                for row in range(rows):
                    z,Z=low+(high-low)*levels[row],low+(high-low)*levels[row+1]
                    # Half-width internal setbacks separate glass pieces; the perimeter
                    # fits continuously under the perimeter frame.
                    trim=pattern['muntinFt']*.24
                    if col or sash:q0=q+trim
                    else:q0=q
                    Q0=Q-trim if col+1<cols or sash+1<units else Q
                    z0=z+trim if row or bi else z
                    Z0=Z-trim if row+1<rows or bi+1<len(pattern['bands']) else Z
                    if not (Q0>q0 and Z0>z0):raise ValueError('Pane pattern overruns opening')
                    panes.append((f'b{bi+1}-s{sash+1}-c{col+1}-r{row+1}',q0,Q0,z0,Z0))
            edge+=w
    return panes,bars
