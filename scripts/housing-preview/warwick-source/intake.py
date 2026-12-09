"""Source-first generation. Dependencies: Python 3.10+ and Blender 4.3+. No baseline outputs."""
import argparse, hashlib, html, json, math, subprocess
from pathlib import Path
from photo_fit import PhotoCamera

HERE=Path(__file__).resolve().parent
RECIPE=HERE/'warwick-source-annotations.json'
def hash_bytes(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def dist(a,b):
    return math.dist(a,b)
def footprint_area(poly):
    return abs(sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(poly,poly[1:]+poly[:1])))/2
def inside(x,y,poly):
    return bool(sum((a[1]>y)!=(b[1]>y) and x<a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]) for a,b in zip(poly,poly[1:]+poly[:1]))%2)
def edges(poly):return zip(poly,poly[1:]+poly[:1])
def distance_to_ring(p,poly):
    def segment(a,b):
        dx,dy=b[0]-a[0],b[1]-a[1]
        t=max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)))
        return math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy)
    return min(segment(a,b) for a,b in edges(poly))
def generate(paths,recipe=RECIPE):
    data=json.loads(recipe.read_text())
    observed={hash_bytes(p):p for p in paths}
    choices=[{i['sha256'],*(a['sha256'] for a in data.get('sourceAliases',{}).get(i['role'],[]))}
             for i in data['images']]
    if len(paths)!=3 or len(observed)!=3 or any(len(set(observed)&allowed)!=1 for allowed in choices):
        raise ValueError('This reviewed profile requires the exact original main plan, upper plan, and exterior JPG. Only pinned, registered alternate encodings are accepted.')
    reg=data['registration']; scale=reg['mainScale']['feet']/dist(reg['mainScale']['a'],reg['mainScale']['b'])
    ax,ay=data['outlinePx'][0][0]
    def ft(p):return [(p[0]-ax)*scale,(ay-p[1])*scale]
    a,b=reg['upperAnchors'];c,d=reg['mainAnchors']; r=dist(c,d)/dist(a,b)
    assert abs(a[0]-b[0])<1e-9 and abs(c[0]-d[0])<1e-9
    def upper(p):return ft([c[0]+r*(p[0]-a[0]),c[1]+r*(p[1]-a[1])])
    levels=[]
    for i,p in enumerate(data['outlinePx']):
        ring=list(map(ft if i==0 else upper,p));z,t=data['datumsFt'][i:i+2]
        levels.append({'id':('main','upper')[i],'outlineFt':ring,'baseFt':z,'topFt':t,
                       'wallTopFt':t-(data['slabFt'] if i==0 else 0),'grossStudySf':footprint_area(ring)})
    def wall(story,n):return list(edges(levels[story]['outlineFt']))[n]
    def ir(name):
        x1,y1,x2,y2=data['photoMarks'][name]
        return (x2-x1)/(y2-y1)
    openings=[]
    for o in data['planOpenings']:
        openings.append(dict(o,offsetFt=o['alongWallPx']*scale,widthFt=o['spanPx']*scale,projectionFt=0))
    by={o['id']:o for o in openings}
    traced_openings={o['id']: (o['offsetFt'],o['widthFt']) for o in openings if not o.get('sourcePhotoOnly')}
    lo=by['M-11-672'];a,b=wall(lo['story'],lo['wall'])
    axis_center=a[1]-lo['offsetFt']-lo['widthFt']/2
    profile=data['facadeProfile']
    view=PhotoCamera(profile['camera'])
    photo=data['photoMarks']
    for name in ('livingLower','livingUpper','garageSide'):
        cfg=profile[name];o=by[cfg['opening']];lev=levels[o['story']];a,b=wall(o['story'],o['wall'])
        center=a[1]-o['offsetFt']-o['widthFt']/2 if name=='garageSide' else axis_center
        h=(lev['wallTopFt']-lev['baseFt'])*cfg['storyHeightShare']
        w=h*ir(name)*cfg['photoAspectCorrection']
        sill=min(cfg.get('sillTargetFt',o['sillFt']),lev['wallTopFt']-lev['baseFt']-h-.29)
        fit=profile['windowBand'].get('frontStackFit',{}).get(name,{})
        head=min(fit.get('headFt',sill+h),lev['wallTopFt']-lev['baseFt']-.12)
        sill=fit.get('sillFt',sill)
        h=head-sill
        if h<=0:
            raise ValueError('Invalid stacked-window sill and head: '+o['id'])
        reach=cfg['popoutDepthFt']
        q=profile['panePatterns'][o['id']]['sourceQuadPx']
        yl,yr,zb,zt=view.x_face_fit(q,a[0]+(reach-.145 if reach else -.205))
        if name=='garageSide':
            # This garage flank is strongly foreshortened. Fit the glass in
            # the actual wall plane instead of using the width of a 2D box.
            center=(yl+yr)/2
            w=yr-yl
            sill=max(.8,zb-lev['baseFt'])
            h=min(zt,lev['wallTopFt']-.21)-sill
        else:
            # Preserve stacked center and plan widths. Fit the limiting sill
            # and head against the measured sash corners on their own planes.
            w=min(w+1.28,yr-yl)
            sill=max(.85,zb-lev['baseFt']) if name=='livingLower' else zb-lev['baseFt']
            if name=='livingLower':
                # This window projects ahead of the upper floor plate. The
                # front bay may have a raised masonry head without moving
                # the floor datum or cutting the level-two slab.
                upper_front=max(p[0] for p in levels[1]['outlineFt'])
                if a[0]-upper_front<1.5:
                    raise ValueError('Raised front glazing head would conflict with upper slab')
                h=min(zt-lev['baseFt'],10.33)-sill
                o['raisedHostTopFt']=sill+h+.38
            else:
                h=min(zt-lev['baseFt'],lev['wallTopFt']-lev['baseFt']-.12)-sill

        o.update(offsetFt=a[1]-center-w/2,widthFt=w,heightFt=h,sillFt=sill,projectionFt=reach,
                 sash={'style':'divided-light casement','columns':cfg['sashColumns'],'rows':cfg.get('sashRows'),'mullionFt':cfg.get('sashMullionFt',.108),'railFraction':cfg['transom']},
                 referenceFeature=name,apparentPhotoRatio=ir(name),evidence='Photo proportions fitted to the registered wall host. Depth and perspective correction are assumptions.')
        if reach:
            face=data['photoMarks'][cfg['surround']];glass=data['photoMarks'][name]
            side=min(w*((face[2]-face[0])/(glass[2]-glass[0])-1)/2,o['offsetFt']-.16,dist(a,b)-o['offsetFt']-w-.16)
            cap_uv=((172,250),(270,254)) if name=='livingLower' else ((547,252),(642,262))
            cap_x=a[0]+reach+.36
            cap_z=sum(view.at(uv,0,cap_x)[2] for uv in cap_uv)/2
            o['popout']={'depthFt':reach,'sideTrimFt':side,'baseFt':.28,
                         'capFromOpeningHeadFt':max(.62,cap_z-.12-(lev['baseFt']+sill+h)),
                         'capProjectionFt':reach+.36,'finish':'siding'}
        if name in ('garageSide','livingLower'):
            # The studied exterior casings do not move the structural plan
            # aperture. The garage has boxed sidelights; the lower living
            # opening instead has narrow jamb closures behind its casing.
            o['projectingSash']={k:o[k] for k in ('offsetFt','widthFt','heightFt','sillFt')}
            o['offsetFt'],o['widthFt']=traced_openings[o['id']]
            o['evidence']='Plan-traced rough opening with a separate projecting sash assembly fitted to the reference photo.'
    entry_cfg=profile['entry']
    entry=by[entry_cfg['opening']]
    facade_glass=by[entry_cfg['frontGlazing']]
    ea,eb=wall(facade_glass['story'],facade_glass['wall'])
    door_a,door_b=wall(entry['story'],entry['wall'])
    assert abs(door_a[1]-door_b[1])<1e-6 and abs(ea[0]-eb[0])<1e-6
    entry['sash']={'style':'recessed glazed door with fixed transom','columns':2,'railFraction':.78}
    elevations=[]
    for i,l in enumerate(levels):
        for n,(a,b) in enumerate(edges(l['outlineFt'])):
            L=dist(a,b)
            os=sorted([o for o in openings if o['story']==i and o['wall']==n],key=lambda o:o['offsetFt'])
            prev=0
            for o in os:
                pos=o['offsetFt'];end=pos+o['widthFt']
                if pos<prev-1e-6 or end>L+1e-6 or o['sillFt']+o['heightFt']>max(l['wallTopFt'],o.get('raisedHostTopFt',0))-l['baseFt']+1e-6:
                    raise ValueError('Opening does not fit its host: '+o['id'])
                if t:=o.get('popout'):
                    unit=o.get('projectingSash',o)
                    p=unit['offsetFt'];q=p+unit['widthFt']
                    if p-t['sideTrimFt']<0 or q+t['sideTrimFt']>L:
                        raise ValueError('Projecting surround overruns wall: '+o['id'])
                prev=end
            elevations.append(dict(story=i,wall=n,a=a,b=b,lengthFt=L,bottomFt=l['baseFt'],topFt=l['wallTopFt'],openings=os))
    garage=by['M-6-1141']; ga,gb=wall(garage['story'],garage['wall']);side=ga[1]
    garage_depth=max(p[1] for p in levels[0]['outlineFt'])-side
    photo=data['photoMarks'];face=photo['dormerFace'];eave=photo['garageSideEave'];glass=photo['dormerGlass']
    # Use the whole cheek-to-cheek module, then size glazing within it. The
    # street image is oblique, so these ratios guide the design, not a survey.
    face_span=garage_depth*min(.77,max(.56,(face[2]-face[0])/(eave[2]-eave[0])*.91))
    dorm_cfg=profile['dormer']
    rough_span=min(face_span*dorm_cfg['spanCompensation'],
                   garage_depth-dorm_cfg['nearCheekMarginFt']-dorm_cfg['rearCheekMarginFt'])
    roof_cfg=profile['roofConnector']
    garage_ridge,_,garage_peak=view.at(photo['garagePeak'],1,side)
    living_x=max(p[0] for p in levels[1]['outlineFt'])
    _,living_ridge,living_peak=view.at(photo['livingPeak'],0,living_x)
    _,rake_tail_y,rake_tail_z=view.at(photo['livingRakeTailPx'],0,living_x)
    right_eave=max(p[0] for p in levels[0]['outlineFt'])
    left_eave=ft([1005,154])[0]
    garage_eave=levels[1]['baseFt']+1
    slope=(garage_peak-garage_eave)/(right_eave-garage_ridge)
    face_x=right_eave-dorm_cfg['flankSetbackFromEaveFt']
    yl,yr,gs,gh=view.x_face_fit(profile['panePatterns']['garage-dormer']['sourceQuadPx'],face_x-.04)
    # Keep a bearing margin at the ends of the garage, even for oblique
    # marks. Do not use the perspective box to infer the roof depth.
    glass_span=min(yr-yl,rough_span-.48)
    center=max(side+glass_span/2+.48,min(-glass_span/2-.16,(yl+yr)/2))
    apron=dorm_cfg['shingleApronFt']
    roof_front=gs-apron
    front_top=max(gh+.55,garage_peak-dorm_cfg['gableCapDropFt'])
    back_x=face_x-(front_top-garage_eave-slope*(right_eave-face_x))/(slope-dorm_cfg['shedSlope'])
    cheek0=max(side+.12,center-glass_span/2-dorm_cfg['nearTrimFt'])
    cheek1=min(.08,center+glass_span/2+dorm_cfg['farTrimFt'])
    skirt_x=right_eave+dorm_cfg['skirtEaveXOverhangFt']
    skirt_eave=[view.at(uv,0,skirt_x)[2] for uv in photo['dormerLowerSkirtPx']]
    dormer={'shedSlope':dorm_cfg['shedSlope'],'faceSpanFt':cheek1-cheek0,'cheekSpanYFt':[cheek0,cheek1],
            'glassWidthFt':glass_span,'glassHeightFt':gh-gs,'glassHeadFt':gh,'glassSillFt':gs,
            'capTopFt':front_top,'yardCenterFt':center,'frontXFt':face_x,'backXFt':back_x,
            'apronBottomFt':roof_front,'skirtXFt':skirt_x,'skirtEaveFt':sum(skirt_eave)/2,
            'mainPeakFt':garage_peak,'sideEaveFt':11,'bankColumns':dorm_cfg['bankColumns'],
            'apparentPhotoRatio':ir('dormerGlass'),'sourceSpanShare':(face[2]-face[0])/(eave[2]-eave[0]),
            'evidence':'Four photographed glass corners fitted to a plan-constrained flank plane. The roof depths remain study assumptions.'}
    y1=ea[1]-facade_glass['offsetFt']+entry_cfg['sideAllowanceFt']
    y0=y1-facade_glass['widthFt']-2*entry_cfg['sideAllowanceFt']
    glass_high=ea[1]-facade_glass['offsetFt']
    glass_low=glass_high-facade_glass['widthFt']
    front=ea[0]+entry_cfg['canopyDepthFt']
    lintel=[view.at(uv,0,front) for uv in photo['entryBrickLintelPx']]
    lo=max(eb[1],min(v[1] for v in lintel));hi=min(ea[1],max(glass_high+.38,max(v[1] for v in lintel)))
    z=sum(v[2] for v in lintel)/2
    # Shingles on the short right-hand connector are separate from the
    # projecting brick portal. Fit its eave on the garage return plane.
    elbow_y=ea[1]-.12
    eave=[view.at(p,1,elbow_y) for p in photo['entryReturnRoofPx']]
    # Use the right portal side as a deeper reveal, not a door jamb in
    # the front glazing. Rotate only the actual stoop to the plan door.
    door_hi=door_a[0]-entry['offsetFt']
    door_lo=door_hi-entry['widthFt']
    portico={'wallXFt':ea[0],'depthFt':entry_cfg['canopyDepthFt'],'sideReturnFt':entry_cfg['brickReturnFt'],
             'spanYFt':[y0,y1],'soffitFt':z,
             'roofSpanYFt':[lo,hi],'roofBackXFt':ea[0]-.10,'roofFrontXFt':front,
             'connectorEaveFt':eave,'hostOpening':facade_glass['id'],
             'entryOpening':entry['id'],'glazingReview':entry_cfg['glazingReview'],'frontGlazingYFt':[glass_low,glass_high],
             'doorStoop':{'wallYFt':door_a[1],'spanXFt':[door_lo-.54,door_hi+.54],'depthFt':2.92},
             'stepWidthFt':entry['widthFt']+1.08,'maxStepProjectionFt':2.92}
    # Plan-first paver apron meets the garage opening. Approaching from the
    # visible street curve, the two sides narrow before opening to the court.
    # These stations are design allowances, aligned to the photographed route.
    x0=min(ga[0],gb[0]);x1=max(ga[0],gb[0])
    camera=profile['camera']
    cx,cy,cz=camera['locationFt'];p,q=camera['principalPixels'];f=camera['focalPixels']
    yaw,pitch=camera['yawRad'],camera['pitchRad']
    u=[math.cos(yaw),math.sin(yaw),0];r=[u[1],-u[0],0]
    fw=[u[0]*math.cos(pitch),u[1]*math.cos(pitch),math.sin(pitch)]
    up=[-u[0]*math.sin(pitch),-u[1]*math.sin(pitch),math.cos(pitch)]
    def ground(uv):
        x,y=uv
        v=[fw[i]+r[i]*(x-p)/f+up[i]*(q-y)/f for i in range(3)]
        if v[2]>=-.01:raise ValueError('Driveway landmark too close to the horizon')
        d=(-.046-cz)/v[2]
        return [cx+d*v[0],cy+d*v[1]]
    trace=data['photoMarks']['drivewayStations']
    left=[ground(p) for p in trace['approachLeft']];right=[ground(p) for p in trace['approachRight']]
    driveway={'garageYFt':side,'basis':'Photo ground-ray approach plus threshold-anchored court. Design grade, not surveyed.',
      'pointsFt':[[x0+.08,side],[x1-.10,side],[x1+.36,-31.4],[85.0,-39.0],*reversed(right),
                 *left,[64.45,-46.4],[61.1,-43.15],[57.35,-41.0],[54.60,-38.65],[54.7,-33.75],
                 [57.15,-30.3],[x0+.08,-27.3]]}
    # The site walk is a separate spur. It joins the existing court edge
    # without translating the plan-controlled door, stoop, or driveway.
    stoop=portico['doorStoop']
    ax0,ax1=stoop['spanXFt']
    front_stoop=stoop['wallYFt']-stoop['depthFt']
    court_x=driveway['pointsFt'][0][0]
    court_hi=driveway['pointsFt'][0][1]-.08
    portico['courtWalkFt']=[[ax0,front_stoop+.07],[ax1,front_stoop+.07],
                           [court_x,court_hi],[court_x,front_stoop-2.94],
                           [ax1-.22,front_stoop-3.58],[ax0,front_stoop-1.19]]
    partitions=[];trim_count=0
    for i,lines in enumerate(data['interiorLinesPx']):
        items=[];poly=levels[i]['outlineFt']
        for pair in lines:
            a,b=map(ft,pair);ln=dist(a,b);u=[(b[0]-a[0])/ln,(b[1]-a[1])/ln];pts=[]
            for p,dir in ((a,1),(b,-1)):
                off=distance_to_ring(p,poly);s=max(0.,.32-off) if off<.20 and ln>.75 else 0.
                q=[p[0]+dir*u[0]*s,p[1]+dir*u[1]*s]
                if s and inside(*q,poly) and distance_to_ring(q,poly)>.27:pts.append(q);trim_count+=1
                else:pts.append(p)
            items.append(pts)
        partitions.append(items)
    st=data['stair'];x,y=ft(st['originPx'])
    stair={'x':x,'y':y,'runFt':st['runPx']*scale,'widthFt':st['widthPx']*scale,'risers':st['risers'],
           'riseFt':levels[1]['baseFt']-levels[0]['baseFt']}
    def bay(id,rect,axis,rise,e):
        a,b=map(ft,[rect[:2],rect[2:]])
        return dict(id=id,x=[min(a[0],b[0]),max(a[0],b[0])],y=[min(a[1],b[1]),max(a[1],b[1])],axis=axis,riseFt=rise,eaveFt=e)
    z=levels[1]['topFt'];g=levels[0]['topFt']
    connector=bay('center-shed-return',roof_cfg['lowerRectInPlanPx'],'shed',roof_cfg['highFt']-roof_cfg['lowFt'],roof_cfg['lowFt'])
    connector['lapStartFt']=roof_cfg['sideCladdingStartFt']
    connector['soffitDepthFt']=roof_cfg['soffitDepthFt']
    garage_bay=bay('garage',[1005,154,1469,473],'x',garage_peak-(g+1),g+1)
    garage_bay['ridgeFt']=garage_ridge
    living_bay=bay('living-gable',[322,542,995.36,860],'y',living_peak-z,z)
    living_bay['y'][1]=rake_tail_y
    living_bay['ridgeFt']=living_ridge
    living_bay['rightEaveFt']=rake_tail_z
    living_bay['frontTailStartsYFt']=max(y for x,y in levels[1]['outlineFt'] if abs(x-living_x)<1e-5)
    roof=[
       [garage_bay,bay('south-wing',[106,600,446,862],'x',8.1,g+.25),
        bay('living-low',[444,154,1005,862],'x',4.6,g+.05),bay('back',[242,154,446,354],'x',7.4,g+.25),connector],
       [bay('upper-main',[445,154,820,730],'x',roof_cfg['secondaryRidgeFt']-z,z),living_bay,bay('upper-wing',[323,600,448,860],'x',6,z)]]
    # Lower the top of the two upper front return walls where the sloping
    # timber/roof envelope intersects them. The plan footprint and hosting
    # of the upper window stay intact.
    for e in elevations:
        if e['story']==1 and e['wall'] in (2,3):
            e['topSlope']={'ridgeYFt':living_ridge,'peakFt':living_peak,
                           'eaveYFt':rake_tail_y,'eaveFt':rake_tail_z}
    gable_quad=profile['panePatterns']['court-gable-light']['sourceQuadPx']
    recess=.095
    ga,gb,gc,gd=[view.at(p,1,side+recess) for p in gable_quad]
    gable={'x':[(ga[0]+gb[0])/2,(gc[0]+gd[0])/2],
           'y':side,'recessFt':recess,
           'bottomFt':(gb[2]+gc[2])/2,'topFt':(ga[2]+gd[2])/2}
    if min(gable['x'][0]-garage_bay['x'][0],garage_bay['x'][1]-gable['x'][1])<1:
        raise ValueError('Photo-reprojected gable light falls outside garage gable bearings')
    opening_conflicts=[]
    photo_only=[]
    for o in openings:
        if o.get('sourcePhotoOnly'):
            photo_only.append({'id':o['id'],'modeledWidthFt':o['widthFt'],'note':o['evidence']})
            continue
        origin,span=traced_openings[o['id']]
        off,w=o['offsetFt'],o['widthFt']
        if max(abs((off+w/2)-(origin+span/2)),abs(w-span))>.18:
            opening_conflicts.append({
                'id':o['id'],'tracedPlanStationFt':origin,'tracedPlanWidthFt':span,
                'photoVariantStationFt':off,'photoVariantWidthFt':w,
                'centerAdjustmentFt':(off+w/2)-(origin+span/2),
                'widthAdjustmentFt':w-span,
                'policy':'Generated SVG, GLB and IFC share the selected photo-reconciled opening. This is not a verified original plan aperture dimension.',
            })
    return dict(schema=1,project='Warwick',status='assumption-based-design-study',sourceManifest=data['images'],levels=levels,
                datumPolicy='Main listing plan scaled by nominal 18 ft two-car garage opening. Upper fit by reviewed stair landmarks. Photo is uncalibrated.',
                wallFt=data['wallFt'],slabFt=data['slabFt'],openingSourceConflicts=opening_conflicts,photoOnlyOpenings=photo_only,sourceEvidence=data['sourceEvidence'],openingAuthority='plan-entry-photo-window-study',openings=openings,elevations=elevations,partitions=partitions,partitionEndTrims=trim_count,
                porch=list(map(ft,data['porchPx'])),loftOption=list(map(ft,data['loftOptionPx'])),stair=stair,
                labels=[[(n,ft(p)) for n,p in labels] for labels in data['labelsPx']],
                dormer=dormer,roofBays=roof,centerRoof=connector,panePatterns=profile['panePatterns'],garageDepthFt=garage_depth,referenceMarks=photo,portico=portico,driveway=driveway,camera=profile['camera'],presentation=profile['presentation'],tuckFacingFlashing=profile['windowBand']['tuckFlashing'],
                gableLight=gable)
def svg(model,i):
    lev=model['levels'][i];ring=lev['outlineFt']
    def poly(poly,attrs):return '<polygon points="'+' '.join(f'{x:.8f},{-y:.8f}' for x,y in poly)+'" '+attrs+'/>'
    parts=[poly(ring,'fill="#efeadd" stroke="#344041" stroke-width=".45"')]
    if i==0:parts.append(poly(model['porch'],'fill="#dddccf" stroke="#aaa492" stroke-width=".16"'))
    else:parts.append(poly(model['loftOption'],'fill="none" stroke="#a7b298" stroke-width=".13" stroke-dasharray=".5 .35"'))
    if i==0:
        q=model['portico'];a,b=q['roofSpanYFt'];x=q['roofBackXFt'];d=q['roofFrontXFt']-x
        parts.append(poly([[x,a],[x+d,a],[x+d,b],[x,b]],'data-portico="entry" fill="none" stroke="#b06643" stroke-width=".18" stroke-dasharray=".4 .18"'))
        ds=q['doorStoop'];s,t=ds['spanXFt'];y=ds['wallYFt']
        parts.append(poly([[s,y],[t,y],[t,y-ds['depthFt']],[s,y-ds['depthFt']]],
                          'data-stoop="plan-door" fill="#ded9cb" stroke="#8a795f" stroke-width=".14"'))
        a,b,c=q['connectorEaveFt']
        parts.append(poly([a[:2],b[:2],c[:2],[c[0]-.47,c[1]+1.95],[a[0],a[1]+1.85]],
                          'data-roof-return="entry" fill="none" stroke="#b06643" stroke-width=".14" stroke-dasharray=".4 .18"'))
    def seg(a,b,attrs):
        return f'<line x1="{a[0]:.8f}" y1="{-a[1]:.8f}" x2="{b[0]:.8f}" y2="{-b[1]:.8f}" {attrs}/>'
    for a,b in model['partitions'][i]:parts.append(seg(a,b,'stroke="#344041" stroke-width=".32"'))
    for e in (e for e in model['elevations'] if e['story']==i):
        a,b,L=e['a'],e['b'],e['lengthFt'];u=[(b[0]-a[0])/L,(b[1]-a[1])/L]
        sign=-1 if sum(p[0]*q[1]-p[1]*q[0] for p,q in edges(ring))<0 else 1
        ext=[u[1]*sign,-u[0]*sign]
        for o in e['openings']:
            pos=lambda t,h=0:[a[0]+u[0]*t+ext[0]*h,a[1]+u[1]*t+ext[1]*h]
            t=o['offsetFt'];w=o['widthFt']
            parts.append(seg(pos(t),pos(t+w),f'data-opening="{o["id"]}" data-kind="{o["kind"]}" stroke="#4a899f" stroke-width=".34"'))
            if o['id']==model['portico']['entryOpening']:
                x,y=pos(t+w)
                X,Y=pos(t+w,-w)
                Q,R=pos(t)
                parts.append(seg([x,y],[X,Y],'data-door-swing="plan-entry" stroke="#666057" stroke-width=".16"'))
                parts.append(f'<path d="M {X:.5f} {-Y:.5f} A {w:.5f} {w:.5f} 0 0 0 {Q:.5f} {-R:.5f}" fill="none" stroke="#666057" stroke-width=".11"/>')
            if q:=o.get('popout'):
                s=q['sideTrimFt'];d=q['depthFt']
                uo=o.get('projectingSash',o)
                left=uo['offsetFt']-s; right=uo['offsetFt']+uo['widthFt']+s
                parts.append(poly([pos(left),pos(right),pos(right,d),pos(left,d)],f'data-popout="{o["id"]}" fill="none" stroke="#b06643" stroke-width=".18"'))
        if L>=4:
            x=(a[0]+b[0])/2+ext[0]*1;y=(a[1]+b[1])/2+ext[1]*1
            parts.append(f'<text x="{x:.4f}" y="{-y:.4f}" class="dim">{L:.1f} ft</text>')
    st=model['stair'];x,y,run,width=(st[k] for k in ('x','y','runFt','widthFt'))
    parts.append(poly([[x,y],[x+run,y],[x+run,y+width],[x,y+width]],'data-stair="shared" fill="#dfbd9b" stroke="#765336" stroke-width=".14"'))
    for j in range(1,st['risers']):
        X=x+run*j/st['risers'];parts.append(seg([X,y],[X,y+width],'stroke="#9d7d63" stroke-width=".08"'))
    for name,(x,y) in model['labels'][i]:parts.append(f'<text class="room" x="{x:.4f}" y="{-y:.4f}">{html.escape(name)}</text>')
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -7 106 64"><style>'
      'text{font-family:Arial,sans-serif;fill:#283d3c}.room,.dim{font-size:1px;text-anchor:middle;paint-order:stroke;stroke:#f7f3e8;stroke-width:.28}.dim{font-size:.88px}.title{font-size:2px;font-weight:bold}.sub{font-size:.9px}</style>'
      '<rect x="-14" y="-7" width="106" height="64" fill="#f7f3e8"/>'
      f'<text x="-11" y="-3.7" class="title">WARWICK / {lev["id"].upper()} LEVEL</text>'
      '<text x="-11" y="-1.9" class="sub">Plan-controlled entry study · orange outlines are projecting façade elements</text>'
      +''.join(parts)+'</svg>')
def run(paths,out,render=False,blender='blender',render_width=1460,render_samples=68,entry_view=False):
    model=generate(paths)
    out.mkdir(parents=True,exist_ok=False)
    spec=out/'Warwick-generated-geometry.json'
    spec.write_text(json.dumps(model,indent=2)+'\n')
    conflict=['# Warwick source reconciliation', '',
              'The entrance location follows the main plan. The façade layout is adapted around it. The original floor outlines, partitions and shared stair are retained. The remaining photo-driven opening sizes and locations listed here are not verified original plan dimensions.', '',
              '| Opening | Trace width at study scale | Model width | Center shift along host |',
              '| --- | ---: | ---: | ---: |']
    for o in model['openingSourceConflicts']:
        conflict.append(f"| {o['id']} | {o['tracedPlanWidthFt']:.2f} ft | {o['photoVariantWidthFt']:.2f} ft | {o['centerAdjustmentFt']:+.2f} ft |")
    if not model['openingSourceConflicts']:
        conflict += ['', 'All openings marked in the source plans retain their horizontal host stations and widths at the study scale.']
    for o in model['openings']:
        if 'projectingSash' in o:
            conflict += ['',f"Projecting assembly {o['id']}: {o['widthFt']:.2f} ft plan aperture and {o['projectingSash']['widthFt']:.2f} ft exterior sash."]
    for record in model['photoOnlyOpenings']:
        conflict += ['',f"Photo-only opening {record['id']}: {record['note']}"]
    for key,value in model['sourceEvidence'].items():
        conflict += ['',value['note']]
    (out/'Warwick-original-source-conflicts.md').write_text('\n'.join(conflict)+'\n')

    for i,k in enumerate(('main','upper')):(out/f'Warwick-{k}-plan.svg').write_text(svg(model,i))
    def worker(script,*args,threads=7,log_name=None):
        with (out/(log_name or script+'.log')).open('w') as log:
            subprocess.run([blender,'-b','-t',str(threads),'--python-exit-code','1','--python',str(HERE/script),'--',*[str(a) for a in args]],stdout=log,stderr=subprocess.STDOUT,check=True)
    driveway=' '.join(f'{x:.8f},{-y:.8f}' for x,y in model['driveway']['pointsFt'])
    house=' '.join(f'{x:.8f},{-y:.8f}' for x,y in model['levels'][0]['outlineFt'])
    entry_walk=' '.join(f'{x:.8f},{-y:.8f}' for x,y in model['portico']['courtWalkFt'])
    (out/'Warwick-site-court.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-15 -7 144 90">'
        '<rect x="-15" y="-7" width="144" height="90" fill="#f7f3e8"/>'
        f'<polygon data-driveway="court" points="{driveway}" fill="#c6b59f" stroke="#655b4c" stroke-width=".25"/>'
        f'<polygon data-entry-walk="landing-to-court" points="{entry_walk}" fill="#c6b59f" stroke="#655b4c" stroke-width=".19"/>'
        f'<polygon points="{house}" fill="#eee5d5" stroke="#344041" stroke-width=".4"/>'
        '<text x="-11" y="-2" font-family="Arial" font-size="2">WARWICK / GARAGE COURT CONNECTION STUDY</text></svg>')
    glb=(out/'Warwick-generated.glb').resolve()
    worker('model.py',spec.resolve(),glb)
    worker('verify.py',spec.resolve(),out.resolve())
    if render:
        worker('render_warwick.py',glb,(out/'Warwick-generated.jpg').resolve(),1.82,render_width,render_samples,HERE/'mown-grass.jpg',spec.resolve(),threads=4)
    if entry_view:
        worker('render_warwick.py',glb,(out/'Warwick-entry-detail.jpg').resolve(),
               1.82,min(900,render_width),min(34,render_samples),HERE/'mown-grass.jpg',
               spec.resolve(),'entry-detail',threads=4,log_name='render_entry_detail.log')
    return model
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--inputs',nargs=3,type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--render',action='store_true')
    p.add_argument('--render-width',type=int,default=1460)
    p.add_argument('--render-samples',type=int,default=68)
    p.add_argument('--entry-view',action='store_true',help='Also render the plan-controlled return from a closer angle')
    args=p.parse_args()
    result=run(args.inputs,args.out,args.render,render_width=args.render_width,render_samples=args.render_samples,entry_view=args.entry_view)
    print(f'Generated {len(result["openings"])} hosted openings, a roof dormer and two modeled pop-outs from the original input set.')
