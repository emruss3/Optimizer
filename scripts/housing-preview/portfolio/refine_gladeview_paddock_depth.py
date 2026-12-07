"""Rebuild Gladeview and Paddock street depth without moving the plan or access pins.

blender -b -t 2 --python-exit-code 1 -P refine_gladeview_paddock_depth.py -- PLACEMENT_DIR mj02 ga01
Coordinates are local feet. The original studies are built from their V2 meshes, not a property survey.
"""
import pathlib
import sys

import bpy
from mathutils import Vector

ROOT, *SLUGS = sys.argv[sys.argv.index('--') + 1:]
ROOT = pathlib.Path(ROOT)
FT = .3048


def finish(name, rgb, roughness, metallic=0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*rgb, 1)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    return material


def block(name, corners, material):
    faces = ((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v*FT for v in p) for p in corners],[],faces)
    mesh.update()
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(material)
    uv=mesh.uv_layers.new(name='Architectural finish')
    for face in mesh.polygons:
        axis=max(range(3),key=lambda i:abs(face.normal[i]))
        for li in face.loop_indices:
            x,y,z=corners[mesh.loops[li].vertex_index]
            uv.data[li].uv= ((y*.21,z*.23) if axis==0 else (x*.21,z*.23) if axis==1 else (x*.21,y*.23))
    return obj


def box(name, bounds, material):
    x,y,z,X,Y,Z = bounds
    return block(name,[(a,b,c) for c in (z,Z) for a,b in ((x,y),(X,y),(X,Y),(x,Y))],material)


def shed(name, x,X,y,Y,z,Z,thickness,material):
    return block(name,[(a,b,c+d) for d in (-thickness,0) for a,b,c in (
        (x,y,z),(X,y,z),(X,Y,Z),(x,Y,Z))],material)


def reposition(obj, action):
    inv = obj.matrix_world.inverted()
    for v in obj.data.vertices:
        p = obj.matrix_world @ v.co / FT
        q = action(p)
        if q is not None:
            v.co = inv @ (Vector(q)*FT)
    obj.data.update()


def named(name):
    return bpy.data.objects[name]


def bounds(obj):
    points = [obj.matrix_world @ v.co / FT for v in obj.data.vertices]
    return [(min(p[i] for p in points),max(p[i] for p in points)) for i in range(3)]


def reveal_windows(glass_obj, windows, material, sill, edge):
    original_glass=bounds(glass_obj)
    def deeper(p):
        for x,X,y,z,Z,dy in windows:
            if x-.035 < p.x < X+.035 and y-.05 < p.y < y+.085 and z-.035 < p.z < Z+.035:
                return p.x,p.y+dy,p.z
        return None
    reposition(glass_obj,deeper)
    # Window walls already have openings. These jamb liners go from the
    # original face to the newly-set-back glazing rather than dressing a flat plane.
    for i,(x,X,y,z,Z,dy) in enumerate(windows):
        key=f'Street window {i+1}'
        for a in (x-.035,X-.105):
            box(key+' deep jamb return',(a,y-.055,z,a+.14,y+dy+.08,Z),material)
        for a in (z,Z-.13):
            box(key+' deep head and sill return',(x+.01,y-.055,a,X-.01,y+dy+.08,a+.13),material)
        box(key+' drip stone sill',(x-.14,y-.31,z-.17,X+.14,y+.09,z+.01),sill)
        box(key+' shadowed lintel groove',(x-.09,y-.07,Z+.045,X+.09,y+.005,Z+.105),edge)
        # Add inner sash at the depth of the new clear surface. The exterior
        # trim holds its authored position and the sill throws a real shadow.
        box(key+' inset meeting rail',(x+.11,y+dy-.055,(z+Z)/2-.045,X-.11,y+dy+.015,(z+Z)/2+.045),material)
        c=(x+X)/2
        box(key+' inset vertical sash',(c-.043,y+dy-.05,z+.13,c+.043,y+dy+.015,Z-.13),material)
    assert original_glass[0] == bounds(glass_obj)[0], 'Window reveal must not change the layout'


def gladeview():
    # The little photograph roof behind the garage is subordinate to the
    # two street gables. V2 had the hierarchy reversed by over two feet.
    def lower_main(p):
        return (p.x,p.y,20.12+(p.z-20.12)*.53) if p.z > 20.12 else None

    def lower_main_components(obj):
        vertices=[obj.matrix_world @ v.co / FT for v in obj.data.vertices]
        adj={i:set() for i in range(len(vertices))}
        duplicate={}
        for i,v in enumerate(vertices):
            key=tuple(round(c,4) for c in v)
            if key in duplicate:
                j=duplicate[key]
                adj[i].add(j)
                adj[j].add(i)
            else:
                duplicate[key]=i
        for e in obj.data.edges:
            i,j=e.vertices
            adj[i].add(j)
            adj[j].add(i)
        visited=set()
        main=set()
        for i in adj:
            if i in visited:
                continue
            cluster=[i]
            visited.add(i)
            for j in cluster:
                for k in adj[j]:
                    if k not in visited:
                        visited.add(k)
                        cluster.append(k)
            if (min(vertices[j].x for j in cluster)<2.5 and
                max(vertices[j].z for j in cluster)>20.17 and
                all(vertices[j].y>3.1 and vertices[j].x<30.7 for j in cluster)):
                main.update(cluster)
        inv=obj.matrix_world.inverted()
        for i in main:
            q=lower_main(vertices[i])
            if q is not None:
                obj.data.vertices[i].co=inv@(Vector(q)*FT)
        obj.data.update()

    for name in ('Rear navy second story slope',
                 'Rear navy second story front frame mullion','Garage roof ridge cap'):
        lower_main_components(named(name))
    reposition(named('Garage closed ridge end'),lambda p: lower_main(p) if 22 < p.y < 24 and p.x<30.7 else None)
    # The navy gable-end fill is batched with the siding. This preserves
    # the gable at the street on the right and lowers the two end walls.
    def lower_navy_fill(p):
        if p.x < 30.3 and p.y>3.65:
            return lower_main(p)
    reposition(named('Rear navy second story front'),lower_navy_fill)
    # Build a returned portal around the two-car garage aperture and retain
    # the threshold coordinate used by the drive fit check.
    for a in (2.34,21.52):
        box('Garage portal boxed jamb',(a,-4.64,.56,a+.29,-4.04,8.87),cream)
        box('Garage portal inner shadow',(a+.20,-4.52,2.31,a+.28,-4.13,8.67),charcoal)
    box('Garage portal stepped head',(2.32,-4.77,8.61,21.83,-4.02,8.93),cream)
    box('Garage portal drip rail',(2.24,-4.82,8.91,21.91,-4.05,9.04),cream)
    # Narrow molded seams over the intact overhead leaf create true panel relief.
    for z in (2.51,4.52,6.53):
        box('Garage door rib',(2.74,-4.283,z,21.47,-4.24,z+.046),cream)
    # The porch soffit/steel edge gets full outside returns, but must not
    # borrow any of the garage approach or move its recessed entry.
    shed('Entry three-foot canopy',24.50,32.98,-3.99,.20,10.24,11.12,.14,roof)
    box('Entry canopy deep front fascia',(24.50,-4.02,9.92,32.98,-3.84,10.26),cream)
    box('Entry warm ceiling',(24.52,-3.84,9.96,32.86,-.11,10.00),lightwood)
    box('Entry upright post',(32.07,-3.47,.66,32.55,-2.99,9.96),cream)
    box('Entry column boot',(31.98,-3.56,.65,32.64,-2.9,2.0),sill)
    reveal_windows(named('Rear navy second story front window glazing'), [
        (5.06,9.04,4.04,13.87,18.74,.37), (19.46,23.44,4.04,13.87,18.74,.37),
        (29.71,33.44,2.34,14.09,18.84,.37), (37.71,44.84,-.935,2.87,9.59,.57),
        (37.71,44.84,-.935,13.42,20.09,.57),
    ],cream,sill,charcoal)


def paddock():
    brick=bpy.data.materials['burntbrick']
    shingles=bpy.data.materials['roof']
    # Retain the entire original eight-foot porch and its four column pins.
    # Convert four visually thin stems into masonry piers with shoulder caps.
    for x in (.255,11.105,17.885,28.055):
        box('Porch masonry pier cap',(x-.45,-7.71,4.04,x+.45,-6.64,4.2),sill)
        box('Porch masonry load-bearing pier',(x-.37,-7.63,2.08,x+.37,-6.72,4.07),brick)
        box('Porch painted timber column shoe',(x-.25,-7.46,4.19,x+.25,-6.89,4.32),charcoal)
        box('Porch painted post facing',(x-.25,-7.46,4.32,x+.25,-6.89,10.54),charcoal)
    box('Continuous porch shadow beam',(-.42,-7.54,10.29,28.69,-6.72,10.89),cream)
    box('Porch beam lower drip edge',(-.47,-7.59,10.25,28.73,-6.66,10.35),charcoal)
    for x in (-.41,28.61):
        box('Porch full-depth side cornice',(x-.11,-7.36,10.33,x+.11,-.11,10.71),cream)
    for x in (2,14.6,26):
        box('Porch hanging warm ceiling lamp',(x-.15,-4.22,10.35,x+.15,-3.92,10.57),charcoal)
    # A real shed eyebrow projects out of the forward brick gable. Its
    # eave stands 2.3 feet in front of the brick rather than riding the face.
    shed('Bedroom eyebrow roof',15.33,24.96,-3.30,-.73,20.15,20.94,.13,shingles)
    box('Bedroom eyebrow wrapped fascia',(15.3,-3.35,19.92,24.98,-3.22,20.16),charcoal)
    for x in (15.62,24.46):
        box('Bedroom eyebrow timber corbel',(x,-2.84,19.53,x+.18,-.79,19.94),charcoal)
    reveal_windows(named('Full body porch villa front window glazing'), [
        (4.26,9.99,.04,3.29,10.17,.43),(19.08,25.24,.04,3.29,10.17,.43),
        (4.21,10.26,.04,13.42,19.06,.43),(16.66,23.59,-.92,13.37,19.53,.48),
    ],cream,sill,charcoal)


def combine_added():
    # Collapse generated trim by material so ten catalog placements do not
    # each inherit scores of unnecessary independent draw calls.
    added=[o for o in bpy.context.scene.objects if o.type=='MESH' and o not in original]
    by_material={}
    for obj in added: by_material.setdefault(obj.data.materials[0],[]).append(obj)
    for mt,members in by_material.items():
        if len(members)<2:
            continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in members:o.select_set(True)
        bpy.context.view_layer.objects.active=members[0]
        bpy.ops.object.join()
        members[0].name=mt.name+' profile geometry'


for slug in SLUGS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT/f'{slug}-v2.glb'))
    original=set(bpy.context.scene.objects)
    cream=finish('Warm painted exterior millwork',(.70,.65,.55),.43)
    charcoal=finish('Charcoal timber and shadow edge',(.075,.074,.068),.62)
    sill=finish('Weathered limestone drip cap',(.48,.43,.35),.75)
    lightwood=finish('Natural porch beadboard',(.53,.38,.24),.67)
    roof=finish('Gray canopy shingle',(.115,.105,.093),.82)
    authored_glass=bpy.data.materials['glass'].node_tree.nodes.get('Principled BSDF')
    authored_glass.inputs['Base Color'].default_value=(.12,.17,.19,1)
    authored_glass.inputs['Metallic'].default_value=.17
    authored_glass.inputs['Roughness'].default_value=.2
    {'mj02':gladeview,'ga01':paddock}[slug]()
    combine_added()
    bpy.context.view_layer.update()
    pts=[o.matrix_world @ v.co / FT for o in bpy.context.scene.objects if o.type=='MESH' for v in o.data.vertices]
    print('DEPTH BOUNDS',slug,[[round(f(p[i] for p in pts),4) for i in range(3)] for f in (min,max)],flush=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/f'{slug}-v3.glb'),export_format='GLB',export_texcoords=True,export_normals=True)
