"""Optical and planting finish for the review scene, not the building mesh."""
import math
import random
from mathutils import Vector
import lighting as L


def dormer_optics(bpy, glass, surfaces, preset):
    """Directional sky and ordinary gloss layered over transmitted attic light."""
    panes = [o for o in bpy.data.objects if o.name.startswith('garage-dormer:lite:')]
    if not panes:
        raise RuntimeError('No dormer pane geometry found in the coordinated model')
    finish=glass.copy()
    finish.name='Dormer / neutral low-e study glazing'
    for pane in panes:
        for slot in pane.material_slots:
            slot.material=finish
    nt=finish.node_tree
    n,l=nt.nodes,nt.links
    out=n.get('Material Output')
    base=n.get('Principled BSDF')
    base.inputs['Base Color'].default_value=(.72,.80,.88,1)
    base.inputs['Roughness'].default_value=.028
    base.inputs['Coat Weight'].default_value=.14
    base.inputs['Coat Tint'].default_value=(.94,.98,1,1)
    geo=n.new('ShaderNodeNewGeometry')
    inverse=n.new('ShaderNodeVectorMath');inverse.operation='SCALE'
    inverse.inputs['Scale'].default_value=-1
    l.new(geo.outputs['Incoming'],inverse.inputs[0])
    reflect=n.new('ShaderNodeVectorMath');reflect.operation='REFLECT'
    l.new(inverse.outputs['Vector'],reflect.inputs[0])
    l.new(geo.outputs['Normal'],reflect.inputs[1])
    separate=n.new('ShaderNodeSeparateXYZ')
    l.new(reflect.outputs['Vector'],separate.inputs[0])
    # Actual review rays range from about 0.14 at the sill to 0.27 at the
    # head. The canopy boundary slopes across azimuth, not across pane UVs.
    slant=n.new('ShaderNodeMath');slant.operation='MULTIPLY_ADD'
    slant.inputs[1].default_value=.065;slant.inputs[2].default_value=-.048
    l.new(separate.outputs['Y'],slant.inputs[0])
    h=n.new('ShaderNodeMath');h.operation='ADD'
    l.new(separate.outputs['Z'],h.inputs[0]);l.new(slant.outputs[0],h.inputs[1])
    horizon=n.new('ShaderNodeMapRange');horizon.interpolation_type='SMOOTHERSTEP'
    horizon.inputs['From Min'].default_value=.181
    horizon.inputs['From Max'].default_value=.208
    l.new(h.outputs[0],horizon.inputs[0])
    panorama=n.new('ShaderNodeTexEnvironment');panorama.image=surfaces.image('daylight.hdr')
    rot=n.new('ShaderNodeVectorRotate');rot.rotation_type='Z_AXIS'
    rot.inputs['Angle'].default_value=preset.get('reflectionSkyRotation',1.52)
    l.new(reflect.outputs['Vector'],rot.inputs['Vector']);l.new(rot.outputs[0],panorama.inputs['Vector'])
    value=n.new('ShaderNodeRGBToBW');l.new(panorama.outputs['Color'],value.inputs[0])
    sky_range=n.new('ShaderNodeMapRange')
    sky_range.inputs['From Min'].default_value=.18
    sky_range.inputs['From Max'].default_value=.91
    l.new(value.outputs[0],sky_range.inputs[0])
    sky_tint=n.new('ShaderNodeMixRGB')
    sky_tint.inputs[1].default_value=(.065,.135,.22,1)
    sky_tint.inputs[2].default_value=(.140,.261,.417,1)
    l.new(sky_range.outputs[0],sky_tint.inputs[0])
    # Feed directional radiance to the specular review approximation only;
    # don't paint any pane or use original-image pixels as a window texture.
    sky=n.new('ShaderNodeEmission');sky.inputs[1].default_value=.74
    l.new(sky_tint.outputs[0],sky.inputs[0])
    canopy=n.new('ShaderNodeBsdfAnisotropic')
    canopy.inputs['Color'].default_value=(.85,.82,.21,1)
    canopy.inputs['Roughness'].default_value=.026
    horizon_mix=n.new('ShaderNodeMixShader')
    l.new(horizon.outputs[0],horizon_mix.inputs[0])
    l.new(canopy.outputs[0],horizon_mix.inputs[1]);l.new(sky.outputs[0],horizon_mix.inputs[2])
    weight=n.new('ShaderNodeMapRange')
    weight.inputs['From Min'].default_value=0;weight.inputs['From Max'].default_value=1
    weight.inputs['To Min'].default_value=.43;weight.inputs['To Max'].default_value=.47
    l.new(horizon.outputs[0],weight.inputs[0])
    mix=n.new('ShaderNodeMixShader')
    l.new(weight.outputs[0],mix.inputs[0]);l.new(base.outputs[0],mix.inputs[1])
    l.new(horizon_mix.outputs[0],mix.inputs[2]);l.new(mix.outputs[0],out.inputs['Surface'])


GREEN=[(39,62,27),(59,80,30),(68,89,33),(82,100,36),(101,119,47)]
GOLD=[(111,134,42),(147,161,54),(165,174,72),(91,119,39)]
CREAM=[(209,218,172),(226,230,190),(244,241,210),(252,249,229),(234,233,200)]
PINK=[(151,82,86),(172,103,106),(204,138,119),(224,155,141),(189,116,123)]


def landscape(spec, view, tree, inside):
    """Place planting in metres from source-view ground anchors, clipped to hardscape."""
    rng=random.Random(3508)
    m=.3048
    driveway=[(x*m,y*m) for x,y in spec['driveway']['pointsFt']]
    footprint=[(x*m,y*m) for x,y in spec['levels'][0]['outlineFt']]
    entry_walk=[(x*m,y*m) for x,y in spec['portico']['courtWalkFt']]
    stoop=spec['portico']['doorStoop']
    sa,sb=(x*m for x in stoop['spanXFt'])
    sy,sd=stoop['wallYFt']*m,stoop['depthFt']*m
    def clear(x,y):
        return not (inside(x,y,driveway) or inside(x,y,entry_walk) or inside(x,y,footprint) or sa-.10<x<sb+.10 and sy-sd-.19<y<sy+.05)
    def place(u,v):
        x,y,_=view.at((u,v),2,-.035/m)
        return x*m,y*m
    def leaf(x,y,z,r,count,palette=GREEN):
        L.leaves(x,y,z,r,count,.046,palette)
    def floret(x,y,z,r,palette,count):
        for i in range(count):
            phase=i*2.399963
            t=.89*math.sqrt((i+.3)/count)
            rad=r*t
            a,b=x+math.cos(phase)*rad,y+math.sin(phase)*rad
            c=z+r*.74*math.sqrt(1-t*t)
            sz=r*rng.uniform(.19,.29)
            ux,uy=math.cos(phase)*sz,math.sin(phase)*sz
            L.add('hydrangea petal',rng.choice(palette),[(a,b,c),(a+ux-uy*.4,b+uy+ux*.4,c+.007),
                  (a+ux*1.52,b+uy*1.52,c+.018),(a+ux+uy*.4,b+uy-ux*.4,c+.008),
                  (a-ux*.5,b-uy*.5,c+.002)],[(0,1,2,3),(0,3,4)])
    def drift(poly):
        pts=[place(u,v) for u,v in poly]
        # Irregular continuity along the edges instead of floating circles.
        cx=sum(x for x,y in pts)/len(pts);cy=sum(y for x,y in pts)/len(pts)
        pts=[(cx+(x-cx)*.83,cy+(y-cy)*.71) for x,y in pts]
        # Small soft scallops rather than polygon corners along the lawn.
        for _ in range(2):
            pts=[q for p,t in zip(pts,pts[1:]+pts[:1])
                 for q in ((.77*p[0]+.23*t[0],.77*p[1]+.23*t[1]),
                           (.23*p[0]+.77*t[0],.23*p[1]+.77*t[1]))]
        L.patch('mulch soil',(45,38,27),[(x,y,-.033) for x,y in pts])
        return pts
    def mound(u,v,r,style):
        x,y=place(u,v)
        if not clear(x,y):
            for i in range(1,7):
                options=[(x+i*.06*math.cos(k*math.pi/4),y+i*.06*math.sin(k*math.pi/4)) for k in range(8)]
                loc=next((q for q in options if clear(*q)),None)
                if loc:
                    x,y=loc
                    break
            else:return
        if style=='fir':
            h=r*4.7
            L.taper((x,y,0),(x+.03,y,h*.96),.037,.010,'wood',(91,75,55))
            for i in range(12):
                t=i/12;zz=h*(.14+.83*t)
                rr=r*(.99-.91*t)*(1.0+.11*math.sin(i*2.1))
                leaf(x,y,zz,rr,360,[(39,62,29),(57,79,34),(75,94,39),(89,106,46)])
            return
        hh=r*(.56 if style=='green' else rng.uniform(.54,.75))
        for i in range(7):
            a=i*2.399963;t=r*math.sqrt(i/7)*.66
            xx,yy=x+math.cos(a)*t,y+math.sin(a)*t
            if not clear(xx,yy):continue
            leaf(xx,yy,hh+rng.uniform(-.05,.07),r*rng.uniform(.36,.55),115)
        if style in ('white','pink'):
            for i in range(15 if style=='white' else 12):
                a=i*2.399963
                q=r*math.sqrt((i+.4)/16)*.86
                xx,yy=x+math.cos(a)*q,y+math.sin(a)*q
                if not clear(xx,yy):continue
                zz=hh+r*.58*math.sqrt(max(0,1-(q/r)**2))+rng.uniform(-.028,.055)
                floret(xx,yy,zz,rng.uniform(.085,.137) if style=='white' else rng.uniform(.035,.072),
                       CREAM if style=='white' else PINK,30)
        if style=='grass':
            for _ in range(490):
                a=rng.random()*math.tau;q=rng.random()**.7*r
                xx,yy=x+math.cos(a)*q,y+math.sin(a)*q
                if not clear(xx,yy):continue
                h=r*rng.uniform(.55,1.24);w=.009
                dx,dy=math.cos(a)*h*.40,math.sin(a)*h*.40
                L.patch('ornamental blade',rng.choice(GOLD),[(xx-w,yy,0),(xx+w,yy,0),
                   (xx+dx*.64+w*.42,yy+dy*.64,h*.85),(xx+dx,yy+dy,h),
                   (xx+dx*.64-w*.42,yy+dy*.64,h*.85)])
    for outline in spec['presentation']['mulchDriftsPx']:
        pts=drift(outline)
        xx,yy=zip(*pts)
        for _ in range(245):
            x,y=rng.uniform(min(xx),max(xx)),rng.uniform(min(yy),max(yy))
            if inside(x,y,pts) and clear(x,y):
                rad=rng.uniform(.013,.042)
                L.patch('mulch chip',rng.choice([(85,60,38),(114,82,55),(65,44,31)]),
                        [(x-rad,y,-.028),(x,y-rad*.41,-.027),(x+rad,y,-.023),(x,y+rad*.40,-.027)])
    for u,v,r,style in spec['presentation']['plantingPx']:
        mound(u,v,r,style)
    for u,v,h,r in spec['presentation']['ornamentalTreesPx']:
        x,y=place(u,v)
        if clear(x,y):
            tree(x,y,h,r,.94,GOLD)
    # Perspective-compressed mixed undergrowth closes the roadside horizon.
    for x,y,h,r in [(15,20,5.7,3.0),(13,27,6.8,3.0),(16,34,7.1,3.6),(18,42,7.5,3.8),(5,24,8,4),(-2,-20,8.8,3.8),(6,-21.5,9.7,3.8),(10,-22.4,6.0,3.1)]:
        tree(x,y,h,r,.42)
    a,b=(place(*uv) for uv in spec['presentation']['mowingStripeReferencePx'])
    delta=Vector((b[0]-a[0],b[1]-a[1],0));delta.normalize()
    return (-delta.y,delta.x,0)


def entry_optics(bpy, glass, spec, scene):
    """Clear, warm-lit entry glass and neutral gable light, both actual panes."""
    port=spec['portico']
    for name, ids, tint, gloss in (
        ('Entry / clear low-e', (port['hostOpening'],port['entryOpening']),(.88,.90,.84,1),.075),
        ('Garage gable / clear low-e',('court-gable-light',),(.79,.86,.85,1),.23),
    ):
        material=glass.copy()
        material.name=name
        for ob in scene.objects:
            if any(ob.name.startswith(id+':lite:') for id in ids):
                for slot in ob.material_slots:
                    slot.material=material
        nt=material.node_tree
        bs=nt.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value=tint
        bs.inputs['Coat Weight'].default_value=.17
        bs.inputs['Roughness'].default_value=.029
        direct=nt.nodes.new('ShaderNodeBsdfAnisotropic')
        direct.inputs['Color'].default_value=(.75,.79,.71,1)
        direct.inputs['Roughness'].default_value=.026
        mix=nt.nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=gloss
        nt.links.new(bs.outputs[0],mix.inputs[1]);nt.links.new(direct.outputs[0],mix.inputs[2])
        nt.links.new(mix.outputs[0],nt.nodes.get('Material Output').inputs['Surface'])
    # A small warm foyer practical sits inside the traced plan, not on glass.
    m=.3048
    window_y=sum(port['frontGlazingYFt'])/2
    x=(port['wallXFt']-1.95)*m;y=window_y*m
    entry_light=bpy.data.lights.new('Indirect warm foyer ceiling bounce','AREA')
    entry_light.energy=20;entry_light.shape='DISK';entry_light.size=.52
    entry_light.color=(1,.81,.56)
    if hasattr(entry_light,'specular_factor'):
        entry_light.specular_factor=0
    obj=bpy.data.objects.new(entry_light.name,entry_light)
    scene.collection.objects.link(obj)
    obj.location=(x-.19,y+.12,2.53)
    obj.rotation_euler=Vector((-.11,.12,-1)).to_track_quat('-Z','Y').to_euler()
    L.patch('foyer inner reveal',(37,31,21),[(x-.61,y-.7,.14),(x-.61,y+.7,.14),
             (x-.61,y+.7,2.95),(x-.61,y-.7,2.95)])
    ds=port['doorStoop'];center=sum(ds['spanXFt'])/2*m;threshold=ds['wallYFt']*m
    L.patch('entry oak threshold beyond glazing',(102,72,44),
            [(center-.40,threshold+.08,.021),(center+.40,threshold+.08,.021),
             (center+.40,threshold+.83,.021),(center-.40,threshold+.83,.021)])
    L.patch('warm foyer wall',(79,66,46),[(center-.43,threshold+1.21,.025),
             (center+.43,threshold+1.21,.025),(center+.43,threshold+1.21,2.55),
             (center-.43,threshold+1.21,2.55)])
