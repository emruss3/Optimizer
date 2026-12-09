"""Source-first generation. Dependencies: Python 3.10+ and Blender 4.3+. No baseline outputs."""
import argparse, hashlib, html, json, math, subprocess
from pathlib import Path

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
    expected={i['sha256'] for i in data['images']}
    if len(paths)!=3 or set(observed)!=expected:
        raise ValueError('This reviewed profile requires the exact original main plan, upper plan, and exterior JPG. An unreviewed source needs its own annotations.')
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
    lo=by['M-11-672'];a,b=wall(lo['story'],lo['wall'])
    axis_center=a[1]-lo['offsetFt']-lo['widthFt']/2
    profile=data['facadeProfile']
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
        o.update(offsetFt=a[1]-center-w/2,widthFt=w,heightFt=h,sillFt=sill,projectionFt=reach,
                 sash={'style':'divided-light casement','columns':cfg['sashColumns'],'rows':cfg.get('sashRows'),'mullionFt':cfg.get('sashMullionFt',.108),'railFraction':cfg['transom']},
                 referenceFeature=name,apparentPhotoRatio=ir(name),evidence='Photo proportions fitted to the registered wall host. Depth and perspective correction are assumptions.')
        if reach:
            face=data['photoMarks'][cfg['surround']];glass=data['photoMarks'][name]
            side=min(w*((face[2]-face[0])/(glass[2]-glass[0])-1)/2,o['offsetFt']-.16,dist(a,b)-o['offsetFt']-w-.16)
            o['popout']={'depthFt':reach,'sideTrimFt':side,'baseFt':.28,'capFromOpeningHeadFt':.54,
                         'capProjectionFt':reach+.36,'finish':'trim' if name=='livingLower' else 'siding'}
    entry=by[profile['entry']['opening']]
    entry['sash']={'style':'glazed entry with fixed transom','columns':2,'railFraction':.78}
    elevations=[]
    for i,l in enumerate(levels):
        for n,(a,b) in enumerate(edges(l['outlineFt'])):
            L=dist(a,b)
            os=sorted([o for o in openings if o['story']==i and o['wall']==n],key=lambda o:o['offsetFt'])
            prev=0
            for o in os:
                pos=o['offsetFt'];end=pos+o['widthFt']
                if pos<prev-1e-6 or end>L+1e-6 or o['sillFt']+o['heightFt']>l['wallTopFt']-l['baseFt']+1e-6:
                    raise ValueError('Opening does not fit its host: '+o['id'])
                if o.get('popout') and (pos-o['popout']['sideTrimFt']<0 or end+o['popout']['sideTrimFt']>L):
                    raise ValueError('Projecting surround overruns wall: '+o['id'])
                prev=end
            elevations.append(dict(story=i,wall=n,a=a,b=b,lengthFt=L,bottomFt=l['baseFt'],topFt=l['wallTopFt'],openings=os))
    garage=by['M-6-1141']; ga,gb=wall(garage['story'],garage['wall']);side=ga[1]
    garage_depth=max(p[1] for p in levels[0]['outlineFt'])-side
    photo=data['photoMarks'];face=photo['dormerFace'];eave=photo['garageSideEave'];glass=photo['dormerGlass']
    # Use the whole cheek-to-cheek module, then size glazing within it. The
    # street image is oblique, so these ratios guide the design, not a survey.
    face_span=garage_depth*min(.77,max(.56,(face[2]-face[0])/(eave[2]-eave[0])*.91))
    glass_span=face_span*((glass[2]-glass[0])/(face[2]-face[0]))
    dorm_cfg=profile['dormer']
    face_span=min(face_span*dorm_cfg['spanCompensation'],garage_depth-dorm_cfg['nearCheekMarginFt']-dorm_cfg['rearCheekMarginFt'])
    glass_span=face_span*((glass[2]-glass[0])/(face[2]-face[0]))
    glass_h=glass_span/(ir('dormerGlass')*dorm_cfg['photoAspectCorrection'])
    roof_cfg=profile['roofConnector']
    garage_peak=levels[1]['baseFt']+1+roof_cfg['garageRiseFt']
    front_top=garage_peak-dorm_cfg['gableCapDropFt']
    right_eave=max(p[0] for p in levels[0]['outlineFt'])
    left_eave=ft([1005,154])[0];span=right_eave-left_eave
    garage_eave=levels[1]['baseFt']+1
    slope=(garage_peak-garage_eave)/(span/2)
    face_x=right_eave-dorm_cfg['flankSetbackFromEaveFt']
    face_roof=garage_eave+slope*(right_eave-face_x)
    back_x=face_x-(front_top-face_roof)/(slope-dorm_cfg['shedSlope'])
    dormer={'shedSlope':dorm_cfg['shedSlope'],'faceSpanFt':face_span,'glassWidthFt':glass_span,'glassHeightFt':glass_h,
            'glassHeadFt':front_top-.64,'glassSillFt':front_top-.64-glass_h,'capTopFt':front_top,
            'yardCenterFt':side+dorm_cfg['nearCheekMarginFt']+face_span*.50,
            'frontXFt':face_x,'backXFt':back_x,
            'mainPeakFt':garage_peak,'sideEaveFt':11,'bankColumns':dorm_cfg['bankColumns'],'apparentPhotoRatio':ir('dormerGlass'),
            'sourceSpanShare':(face[2]-face[0])/(eave[2]-eave[0]),'evidence':'Source photo widths fitted to garage eave. Vertical and depth dimensions remain study assumptions.'}
    ea,eb=wall(entry['story'],entry['wall'])
    entry_cfg=profile['entry']
    y1=ea[1]-entry['offsetFt']+entry_cfg['sideAllowanceFt'];y0=y1-entry['widthFt']-2*entry_cfg['sideAllowanceFt']
    portico={'wallXFt':ea[0],'depthFt':entry_cfg['canopyDepthFt'],'sideReturnFt':entry_cfg['brickReturnFt'],
             'spanYFt':[y0,y1],'soffitFt':entry['heightFt']+.32,
             'roofSpanYFt':[min(ea[1],eb[1]),max(ea[1],eb[1])],
             'roofBackXFt':ea[0]-.16,'roofFrontXFt':ea[0]+entry_cfg['canopyDepthFt'],
             'hostOpening':entry['id'],'stepWidthFt':entry['widthFt']+1.44,'maxStepProjectionFt':4.17}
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
    roof=[
       [bay('garage',[1005,154,1469,473],'x',roof_cfg['garageRiseFt'],g+1),bay('south-wing',[106,600,446,862],'x',8.1,g+.25),
        bay('living-low',[444,154,1005,862],'x',4.6,g+.05),bay('back',[242,154,446,354],'x',7.4,g+.25),connector],
       [bay('upper-main',[445,154,820,730],'x',roof_cfg['secondaryRidgeFt']-z,z),bay('living-gable',[322,542,995.36,860],'y',roof_cfg['livingRidgeFt']-z,z),bay('upper-wing',[323,600,448,860],'x',6,z)]]
    return dict(schema=1,project='Warwick',status='assumption-based-design-study',sourceManifest=data['images'],levels=levels,
                datumPolicy='Main listing plan scaled by nominal 18 ft two-car garage opening. Upper fit by reviewed stair landmarks. Photo is uncalibrated.',
                wallFt=data['wallFt'],slabFt=data['slabFt'],openings=openings,elevations=elevations,partitions=partitions,partitionEndTrims=trim_count,
                porch=list(map(ft,data['porchPx'])),loftOption=list(map(ft,data['loftOptionPx'])),stair=stair,
                labels=[[(n,ft(p)) for n,p in labels] for labels in data['labelsPx']],
                dormer=dormer,roofBays=roof,centerRoof=connector,panePatterns=profile['panePatterns'],garageDepthFt=garage_depth,referenceMarks=photo,portico=portico,driveway=driveway,camera=profile['camera'],tuckFacingFlashing=profile['windowBand']['tuckFlashing'],
                gableLight={'x':[ft([1214,473])[0],ft([1243,473])[0]],'y':side,'bottomFt':15.2,'topFt':20.5})
def svg(model,i):
    lev=model['levels'][i];ring=lev['outlineFt']
    def poly(poly,attrs):return '<polygon points="'+' '.join(f'{x:.8f},{-y:.8f}' for x,y in poly)+'" '+attrs+'/>'
    parts=[poly(ring,'fill="#efeadd" stroke="#344041" stroke-width=".45"')]
    if i==0:parts.append(poly(model['porch'],'fill="#dddccf" stroke="#aaa492" stroke-width=".16"'))
    else:parts.append(poly(model['loftOption'],'fill="none" stroke="#a7b298" stroke-width=".13" stroke-dasharray=".5 .35"'))
    if i==0:
        q=model['portico'];a,b=q['roofSpanYFt'];x=q['roofBackXFt'];d=q['roofFrontXFt']-x
        parts.append(poly([[x,a],[x+d,a],[x+d,b],[x,b]],'data-portico="entry" fill="none" stroke="#b06643" stroke-width=".18" stroke-dasharray=".4 .18"'))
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
            parts.append(seg(pos(t),pos(t+w),f'data-opening="{o["id"]}" stroke="#4a899f" stroke-width=".34"'))
            if q:=o.get('popout'):
                s=q['sideTrimFt'];d=q['depthFt']
                parts.append(poly([pos(t-s),pos(t+w+s),pos(t+w+s,d),pos(t-s,d)],f'data-popout="{o["id"]}" fill="none" stroke="#b06643" stroke-width=".18"'))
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
      '<text x="-11" y="-1.9" class="sub">Source-derived study · orange outlines are projected façade finishes</text>'
      +''.join(parts)+'</svg>')
def run(paths,out,render=False,blender='blender'):
    model=generate(paths)
    out.mkdir(parents=True,exist_ok=False)
    spec=out/'Warwick-generated-geometry.json'
    spec.write_text(json.dumps(model,indent=2)+'\n')
    for i,k in enumerate(('main','upper')):(out/f'Warwick-{k}-plan.svg').write_text(svg(model,i))
    def worker(script,*args,threads=7):
        with (out/(script+'.log')).open('w') as log:
            subprocess.run([blender,'-b','-t',str(threads),'--python-exit-code','1','--python',str(HERE/script),'--',*[str(a) for a in args]],stdout=log,stderr=subprocess.STDOUT,check=True)
    driveway=' '.join(f'{x:.8f},{-y:.8f}' for x,y in model['driveway']['pointsFt'])
    house=' '.join(f'{x:.8f},{-y:.8f}' for x,y in model['levels'][0]['outlineFt'])
    (out/'Warwick-site-court.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-15 -7 144 90">'
        '<rect x="-15" y="-7" width="144" height="90" fill="#f7f3e8"/>'
        f'<polygon data-driveway="court" points="{driveway}" fill="#c6b59f" stroke="#655b4c" stroke-width=".25"/>'
        f'<polygon points="{house}" fill="#eee5d5" stroke="#344041" stroke-width=".4"/>'
        '<text x="-11" y="-2" font-family="Arial" font-size="2">WARWICK / GARAGE COURT CONNECTION STUDY</text></svg>')
    glb=(out/'Warwick-generated.glb').resolve()
    worker('model.py',spec.resolve(),glb)
    worker('verify.py',spec.resolve(),out.resolve())
    if render:
        worker('render_warwick.py',glb,(out/'Warwick-generated.jpg').resolve(),1.82,1376,54,HERE/'mown-grass.jpg',spec.resolve(),threads=4)
    return model
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--inputs',nargs=3,type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--render',action='store_true')
    args=p.parse_args()
    result=run(args.inputs,args.out,args.render)
    print(f'Generated {len(result["openings"])} hosted openings, a roof dormer and two modeled pop-outs from the original input set.')
