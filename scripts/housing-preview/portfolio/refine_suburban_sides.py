"""Rebuild both suburban side elevations and joined roof drainage from exact V3 GLBs.

blender -b -t 2 --python-exit-code 1 -P refine_suburban_sides.py -- PLACEMENT_DIR ga02 mj02
Local coordinates in feet. Side wall, fascia and garage/entry datums stay inside the current screen.
"""
from collections import defaultdict
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Vector

FT = .3048
root, *slugs = sys.argv[sys.argv.index('--') + 1:]
ROOT = Path(root)


def finish(name, color, roughness=.65, metal=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color,1)
    bs.inputs['Roughness'].default_value = roughness
    bs.inputs['Metallic'].default_value = metal
    return m


def mesh(name, points, faces, material=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata([tuple(c*FT for c in p) for p in points], [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    if material:
        data.materials.append(material)
        uv = data.uv_layers.new(name='Foot-referenced sidewall UV')
        for polygon in data.polygons:
            axis = max(range(3),key=lambda a:abs(polygon.normal[a]))
            for i in polygon.loop_indices:
                x,y,z = points[data.loops[i].vertex_index]
                uv.data[i].uv = ((y*.228,z*.29) if axis==0 else (x*.228,z*.29) if axis==1 else (x*.228,y*.228))
    return obj


def box(name, bounds, material=None):
    x,y,z,X,Y,Z = bounds
    assert x < X and y < Y and z < Z, (name,bounds)
    return mesh(name,[(a,b,c) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],
        ((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)),material)


def side(name,x,sign,u,U,y,Y,z,Z,material=None):
    a,b = sorted((x+sign*u,x+sign*U))
    return box(name,(a,y,z,b,Y,Z),material)


def cut_window(owner,x,sign,y,Y,z,Z):
    wall = bpy.data.objects[owner]
    # Bisect only near-wall surfaces. A global Boolean on the layered lap
    # mesh sees thousands of coincident, open trim splines. Splitting each
    # affected side face in its own plane is both safer and deterministic.
    bm=bmesh.new()
    bm.from_mesh(wall.data)
    world=wall.matrix_world.copy()
    inverse=world.inverted()
    def facing(f):
        return all(-.80<(world@v.co).x/FT*sign - x*sign<.38 for v in f.verts)
    for axis,level in ((1,y),(1,Y),(2,z),(2,Z)):
        near=[f for f in bm.faces if facing(f)]
        geom={el for f in near for el in (*f.verts,*f.edges,f)}
        normal=Vector((0,int(axis==1),int(axis==2)))
        bmesh.ops.bisect_plane(bm,geom=list(geom),dist=.000003,
            plane_co=inverse@(normal*level*FT),
            plane_no=(world.to_3x3().transposed()@normal).normalized(),
            clear_inner=False,clear_outer=False)
    dead=[]
    for f in bm.faces:
        if not facing(f):
            continue
        p=(world@f.calc_center_median())/FT
        if y-.00002<=p.y<=Y+.00002 and z-.00002<=p.z<=Z+.00002:
            dead.append(f)
    assert dead,(owner,x,y)
    bmesh.ops.delete(bm,geom=dead,context='FACES')
    bm.to_mesh(wall.data)
    bm.free()
    wall.data.update()
    bpy.context.view_layer.update()
    inv = wall.matrix_world.inverted()
    inward = (inv.to_3x3() @ Vector((-sign,0,0))).normalized()
    for py,opened in (((y+Y)/2,True),(y-.13,False)):
        source = inv @ (Vector((x+sign*.55,py,(z+Z)/2))*FT)
        hit,local,*_ = wall.ray_cast(source,inward)
        near = hit and sign*((wall.matrix_world@local).x/FT-x) > -.72
        assert near != opened,(owner,x,sign,py,opened,(wall.matrix_world@local).x/FT if hit else None)


def window(name,x,sign,y,Y,z,Z,owner=None,divisions=1,privacy=False):
    if owner:
        cut_window(owner,x,sign,y,Y,z,Z)
    # Tenable materials and depth remain in the runtime GLB. Outer flashing and
    # sill project beyond the siding, while the real glazing sits in the opening.
    ox=(x,sign)
    for a in (y,Y-.13):
        side(name+' jamb return',*ox,-.42,.115,a,a+.13,z,Z,trim)
    for a in (z,Z-.13):
        side(name+' head or sill return',*ox,-.42,.115,y+.13,Y-.13,a,a+.13,trim)
    for a in (y-.07,Y):
        side(name+' folded exterior casing',*ox,-.02,.16,a,a+.07,z-.07,Z+.07,trim)
    side(name+' head flashing',*ox,.065,.21,y-.12,Y+.12,Z+.056,Z+.14,trim)
    side(name+' precast drip sill',*ox,-.11,.28,y-.14,Y+.14,z-.134,z+.031,sill)
    side(name+' gasket and interior shade',*ox,-.55,-.49,y+.10,Y-.10,z+.10,Z-.10,shadow)
    for i in range(divisions):
        a=y+.12+i*(Y-y-.24)/divisions
        b=y+.12+(i+1)*(Y-y-.24)/divisions
        side(name+' insulated side glazing',*ox,-.315,-.281,a+.022,b-.022,z+.14,Z-.14,frost if privacy else glass)
        if i:
            side(name+' structural mullion',*ox,-.33,-.206,a-.039,a+.039,z+.12,Z-.12,trim)
    if Z-z>3:
        mid=(z+Z)/2
        side(name+' meeting rail',*ox,-.33,-.22,y+.13,Y-.13,mid-.042,mid+.042,trim)


def paired_returns(name,x,sign,y,Y,z,Z,material):
    for a in (y,Y-.27):
        side(name+' batten or corner post',x,sign,-.028,.125,a,a+.27,z,Z,material)


def wall_panels(name,x,sign,y,Y,z,Z,material,holes):
    # Build the missing Station west ground-floor wall around openings rather
    # than papering over glazing with a texture. Grid panels are watertight.
    a=sorted({y,Y,*[q for w in holes for q in w[:2]]})
    b=sorted({z,Z,*[q for w in holes for q in w[2:]]})
    for l,r in zip(a,a[1:]):
        for lo,hi in zip(b,b[1:]):
            if any(A<= (l+r)/2 <=B and C<=(lo+hi)/2<=D for A,B,C,D in holes):
                continue
            side(name,x,sign,-.50,0,l,r,lo,hi,material)


def laps(name,x,sign,y,Y,z,Z,materials,holes):
    # These are shadow-casting bevelled strips with continuous UV coordinates,
    # not lines painted on the wall. Omit the strips at every rough opening.
    n=0
    while z<Z-.005:
        h=min(Z,z+.42)
        cuts=sorted({y,Y,*[k for a,b,c,d in holes if z<d and h>c for k in (a-.025,b+.025)]})
        for a,b in zip(cuts,cuts[1:]):
            spans=[(z,h)]
            for ya,Yb,za,Zb in holes:
                if ya-.026<(a+b)/2<Yb+.026 and za<h and Zb>z:
                    spans=[(z,min(h,za)),(max(z,Zb),h)]
            for lo,hi in spans:
                if hi-lo<.006:
                    continue
                pts=[(x+sign*u,q,p) for u in (-.025,.075) for q,p in ((a,lo),(b,lo),(b,hi),(a,hi))]
                # Taper the exposed upper edge so the actual overlap casts an
                # approximately 1-inch butt shadow, as on fiber-cement siding.
                for i in (6,7):
                    q=pts[i]
                    pts[i]=(x+sign*.017,q[1],q[2])
                f=((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
                mesh(name,pts,f if sign>0 else [tuple(reversed(k)) for k in f],materials[n%len(materials)])
        z=h
        n+=1


def roof_water(name, start, end, outward, outlet, terminal):
    """Sweep a formed open trough and one-piece outlet/downpipe without gaps.

    The top is open, the two folded ends are capped, and the long run falls
    along its full length. The outlet and elbow share the run's exact floor
    datum before the downpipe returns behind the fascia.
    """
    a,b=Vector(start),Vector(end)
    extent=b-a
    across=Vector((*outward,0))
    # near drip-edge back lip, deep basin and folded front crown with 0.018 ft gauge.
    contour=[(-.12,.03),(-.090,.035),(-.085,-.22),(-.043,-.267),(.111,-.267),
             (.168,-.211),(.178,-.08),(.147,-.056),(.153,-.009),(.179,-.011),
             (.204,-.071),(.196,-.224),(.125,-.289),(-.051,-.289),(-.109,-.238)]
    length=extent.length
    def gutter_row(t):
        base=a+t*extent
        # nominally 1/16 inch per foot toward the outlet.
        base.z -= .0042*length*(max(outlet,1-outlet)-abs(t-outlet))
        return [tuple(base+u*across+Vector((0,0,v))) for u,v in contour]
    ts=sorted({0,1,outlet})
    rows=[gutter_row(t) for t in ts]
    count=len(contour)
    fs=[tuple(reversed(range(count))),tuple((len(ts)-1)*count+i for i in range(count))]
    for j in range(len(ts)-1):
        for i in range(count):
            k=(i+1)%count
            fs.append((j*count+i,j*count+k,(j+1)*count+k,(j+1)*count+i))
    gutter=mesh(name+' continuous capped gutter',sum(rows,[]),fs,zinc)
    out=a+outlet*extent+.032*across
    fall=.0042*length*max(outlet,1-outlet)
    out.z -= fall
    # The actual pipe starts inside the trough. The bottom ring of the elbow
    # blends into the same ring as the wall leader, not a floating duplicate.
    foot=Vector(terminal)
    upper=Vector((foot.x,foot.y,out.z-.84))
    mid=Vector((out.x,out.y,out.z-.49))
    bottom=foot+Vector((.22*outward[0],.22*outward[1],-.18))
    flat=Vector((outward[0],outward[1],0))
    tangent=Vector((-outward[1],outward[0],0))
    profile=((- .126,-.092),(.126,-.092),(.126,.092),(-.126,.092))
    rows=[[tuple(p+i*flat+j*tangent) for i,j in profile] for p in
          (out+Vector((0,0,-.19)),mid,upper,foot,bottom)]
    fs=[(0,1,2,3)]
    for j in range(4):
        for i in range(4):
            k=(i+1)%4
            fs.append((j*4+i,j*4+k,(j+1)*4+k,(j+1)*4+i))
    fs.append((19,18,17,16))
    pipe=mesh(name+' connected outlet elbow and leader',sum(rows,[]),fs,zinc)
    for z in (2.7,7.5,12.4,17.4):
        if z<upper.z-.3:
            centre=Vector((foot.x,foot.y,z))
            points=[tuple(centre+i*flat+j*tangent+Vector((0,0,k))) for k in (-.036,.036)
                    for i,j in ((-.145,-.113),(.143,-.113),(.143,.113),(-.145,.113))]
            mesh(name+' folded leader strap',points,((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)),zinc)
    # A top pipe ring cannot end beneath a disconnected gutter.
    assert gutter.data.vertices and pipe.data.vertices and abs(out.z+fall-(a+extent*outlet).z)<.001


def station():
    lower='Integrated first floor and garage front'
    upper='Main shared second-story body front'
    brick=bpy.data.materials['creambrick']
    lap=[finish('Station side pearl mineral siding '+str(i), tuple(v*f for v in (.53,.517,.484)), .83)
         for i,f in enumerate((.99,1.01,.985,1.02,1))]
    east=33.85
    west=-.25
    west_legacy=(7.47,10.23,3.77,7.99)
    west_living=(31.75,37.47,2.91,8.13)
    wall_panels('Station restored west base brick shell',west,-1,0,41.24,.50,11.08,brick,[west_legacy,west_living])
    window('Station west gallery window',west,-1,*west_legacy,divisions=1)
    window('Station west great room',west,-1,*west_living,divisions=2)
    window('Station east garage privacy light',east,1,8.80,13.04,6.56,8.42,lower,2,True)
    window('Station east kitchen',east,1,30.12,35.98,4.22,8.29,lower,2)
    ew=[(5.1,10.4,13.51,18.25),(16.45,19.34,15.13,17.43),(33.18,37.81,13.31,18.21)]
    ww=[(3.48,6.68,13.32,18.24),(31.8,36.5,13.31,18.21)]
    for i,w in enumerate(ew):
        window(('Station primary side','Station primary bath privacy','Station bedroom four side')[i],east,1,*w,upper,2 if i!=1 else 1,i==1)
    for i,w in enumerate(ww):
        window(('Station bedroom two side','Station bedroom three side')[i],west,-1,*w,upper,2)
    # The original upper west stair-side bay remains open.
    laps('Station east shadow lap',east,1,.22,41,11.15,20.34,lap,ew)
    laps('Station west shadow lap',west,-1,.20,41,11.15,20.34,lap,ww+[(8.57,12.13,12.62,18.36)])
    for x,sign in [(east,1),(west,-1)]:
        paired_returns('Station finished upper outside corner',x,sign,.11,41.18,11.00,20.42,trim)
        side('Station continuous watertable cap',x,sign,-.045,.205,.10,41.14,10.94,11.19,sill)
        side('Station continuous exposed foundation',x,sign,-.09,.072,.07,41.17,.025,.60,admin)
    roof_water('Station right stepped roof eave',(34.14,-2.32,20.34),(34.15,41.59,20.34),(1,0),.931,(33.99,38.62,.54))
    roof_water('Station left upper eave',(-.52,-.64,20.35),(-.52,41.59,20.35),(-1,0),.924,(-.36,38.38,.54))
    roof_water('Station porch front drip edge',(.09,-5.91,9.42),(10.40,-5.91,9.42),(0,-1),.050,(.60,-5.49,.56))
    roof_water('Station projecting loft canopy',(11.1,-3.00,20.66),(19.89,-3.00,20.66),(0,-1),.020,(11.17,-.16,.55))


def gladeview():
    cream='Right front Colonial gable front'
    blue='Rear navy second story front'
    east=49.29
    west=1.75
    em=[(5.50,9.50,3.00,8.36),(26.05,31.44,3.0,8.36)]
    eu=[(6.95,11.40,13.68,18.60),(25.5,31.18,13.68,18.60)]
    wm=[(20.30,24.10,3.02,8.23),(30.18,34.33,4.29,8.24)]
    wu=[(9.20,13.50,13.49,18.58),(31.06,35.72,13.49,18.58)]
    for x,sign,owner,items in [(east,1,cream,em+eu),(west,-1,blue,wm+wu)]:
        for i,item in enumerate(items):
            window(f'Gladeview {"east" if sign>0 else "west"} side opening {i+1}',x,sign,*item,owner,2)
    for name in ('Garage outer eave formed metal gutter','Garage outer eave vertical leader'):
        bpy.data.objects.remove(bpy.data.objects[name],do_unlink=True)
    # Distinct cream lap at the east and original slate blue at the west. East
    # replaces the old almost planar courses with usable upper-wall offsets.
    light=[finish('Gladeview side bone fiber-cement '+str(i),tuple(v*f for v in (.63,.596,.525)),.83)
           for i,f in enumerate((.99,1.018,.98,1.006))]
    slate=[finish('Gladeview side slate fiber-cement '+str(i),tuple(v*f for v in (.267,.365,.43)),.82)
           for i,f in enumerate((1.005,.982,1.024,.99))]
    laps('Gladeview east actual shadow-bar lap',east,1,-.91,38.12,2.63,20.13,light,em+eu)
    laps('Gladeview west actual shadow-bar lap',west,-1,17.86,42.21,2.60,20.12,slate,wm+wu)
    laps('Gladeview west upper actual shadow-bar lap',west,-1,4.0,17.86,11.18,20.12,slate,wu)
    for x,sign,y,Y in [(east,1,-.92,38.12),(west,-1,17.86,42.17)]:
        side('Gladeview side splitface masonry base',x,sign,-.05,.058,y,Y,.04,2.57,bpy.data.materials['stone'])
        side('Gladeview side projecting masonry water table',x,sign,-.025,.21,y,Y,2.40,2.65,sill)
        paired_returns('Gladeview sided corner and board return',x,sign,y,Y,2.62,20.22,trim)
    roof_water('Gladeview upper right full-length eave',(49.67,-1.55,20.49),(49.67,38.60,20.49),(1,0),.928,(49.38,35.62,.41))
    roof_water('Gladeview lower west garage eave',(-.68,-4.77,10.58),(-.68,18.34,10.58),(-1,0),.077,(-.33,-2.99,.49))
    roof_water('Gladeview main rear horizontal eave',(1.41,42.62,20.24),(30.56,42.62,20.24),(0,1),.94,(28.81,42.36,.43))
    roof_water('Gladeview rear roof front lower eave',(1.44,3.37,20.22),(24.78,3.37,20.22),(0,-1),.088,(3.50,3.48,12.72))
    roof_water('Gladeview entry projecting metal drip',(24.53,-4.005,10.22),(32.98,-4.005,10.22),(0,-1),.908,(32.20,-3.46,.62))


def batch_new(original):
    by_material=defaultdict(list)
    for ob in bpy.context.scene.objects:
        if ob.type=='MESH' and ob.name not in original:
            key=ob.data.materials[0]
            # Keep each named drainage path auditable in the actual GLB while
            # merging the repeated cladding, flashing and window components.
            if key != zinc:
                by_material[key].append(ob)
    for material,items in by_material.items():
        if len(items)<2:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        for ob in items: ob.select_set(True)
        bpy.context.view_layer.objects.active=items[0]
        bpy.ops.object.join()
        items[0].name=material.name+' solid side detailing'


for slug in slugs:
    assert slug in ('ga02','mj02')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/f'{slug}-v3.glb'))
    original=set(bpy.data.objects.keys())
    trim=finish('Painted ivory window and corner profiles',(.72,.680,.603),.49)
    glass=finish('Neutral blue low-e sidewall glass',(.105,.153,.185),.19,.25)
    frost=finish('Frosted privacy sidewall glass',(.23,.29,.315),.43,.10)
    sill=finish('Brushed cream cast-stone sill and water table',(.56,.502,.407),.75)
    shadow=finish('Sideward interior window shade',(.049,.047,.044),.84)
    zinc=finish('Folded pearl zinc drainage metal',(.402,.390,.361),.57,.39)
    admin=finish('Matte warm foundation concrete',(.455,.413,.341),.83)
    {'ga02':station,'mj02':gladeview}[slug]()
    batch_new(original)
    bpy.context.view_layer.update()
    bpy.ops.export_scene.gltf(filepath=str(ROOT/f'{slug}-v4.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
