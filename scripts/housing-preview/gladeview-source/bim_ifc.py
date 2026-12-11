"""IFC4 study export of the same Blender meshes used by the GLB."""
import collections
import re
import uuid

FT = .3048
DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'


def guid(name, project='Gladeview'):
    val = uuid.uuid5(uuid.NAMESPACE_URL, 'parcel-proforma/' + project.lower() + '/' + name).int
    return ''.join(DIGITS[(val >> (6 * i)) & 63] for i in reversed(range(22)))


def s(value):
    return "'" + value.replace("'", "''") + "'"


def real(value):
    return f'{value:.7f}'


def agg(items):
    return '(' + ','.join(items) + ')'


class Step:
    def __init__(self, project):
        self.project = project
        self.rows = []

    def add(self, kind, *args):
        n = len(self.rows) + 1
        self.rows.append(f'#{n}={kind.upper()}{agg(args)};')
        return f'#{n}'

    def root(self, kind, key, name, *args):
        return self.add(kind, s(guid(key, self.project)), '$', s(name), '$', *args)

    def write(self, path):
        header = (
            "ISO-10303-21;\nHEADER;\n"
            f"FILE_DESCRIPTION(({s(self.project + ' source-derived study')}),'2;1');\n"
            f"FILE_NAME({s(self.project + '-model.ifc')},'2026-12-08T00:00:00',('Parcel Proforma'),"
            f"('Parcel Proforma'),{s(self.project + ' source compiler')},'Parcel Proforma','');\n"
            "FILE_SCHEMA(('IFC4'));\nENDSEC;\nDATA;\n"
        )
        path.write_text(header + '\n'.join(self.rows) + '\nENDSEC;\nEND-ISO-10303-21;\n')


def write_scene(path, model, scene, roof_interfaces=(), project='Gladeview'):
    f = Step(project)

    def axes(z=0):
        point = f.add('IfcCartesianPoint', agg(map(real, (0, 0, z))))
        return f.add('IfcAxis2Placement3D', point, '$', '$')

    origin = axes()
    ctx = f.add('IfcGeometricRepresentationContext', '$', s('Model'), '3', '0.000001', origin, '$')
    body = f.add('IfcGeometricRepresentationSubContext', s('Body'), s('Model'),
                 '*', '*', '*', '*', ctx, '$', '.MODEL_VIEW.', '$')
    metre = f.add('IfcSIUnit', '*', '.LENGTHUNIT.', '$', '.METRE.')
    area = f.add('IfcSIUnit', '*', '.AREAUNIT.', '$', '.SQUARE_METRE.')
    volume = f.add('IfcSIUnit', '*', '.VOLUMEUNIT.', '$', '.CUBIC_METRE.')
    units = f.add('IfcUnitAssignment', agg((metre, area, volume)))
    proj = f.root('IfcProject', 'project', project + ' source study', '$', '$', '$', agg([ctx]), units)
    site_place = f.add('IfcLocalPlacement', '$', origin)
    site = f.root('IfcSite', 'site', project + ' site study', '$', site_place, '$', '$',
                  '.ELEMENT.', '$', '$', '$', '$', '$')
    building_place = f.add('IfcLocalPlacement', site_place, origin)
    building = f.root('IfcBuilding', 'building', project, '$', building_place, '$', '$',
                      '.ELEMENT.', '$', '$', '$')

    def link(kind, key, parent, children):
        return f.root(kind, key, key, parent, agg(children))

    link('IfcRelAggregates', 'project-site', proj, [site])
    link('IfcRelAggregates', 'site-building', site, [building])
    datum, place, storeys, contents = [], [], [], [[] for _ in model['levels']]
    for i, lev in enumerate(model['levels']):
        z = lev['baseFt'] * FT
        datum.append(z)
        storey_place = f.add('IfcLocalPlacement', building_place, axes(z))
        place.append(f.add('IfcLocalPlacement', storey_place, origin))
        storeys.append(f.root('IfcBuildingStorey', 'storey-' + str(i), lev['id'].title(), '$',
                              storey_place, '$', '$', '.ELEMENT.', real(z)))
    link('IfcRelAggregates', 'building-storeys', building, storeys)

    def shape(verts, tris):
        coords = f.add('IfcCartesianPointList3D', agg(agg(map(real, p)) for p in verts))
        mesh = f.add('IfcTriangulatedFaceSet', coords, '$', '$',
                     agg(agg(str(v + 1) for v in tri) for tri in tris), '$')
        return mesh

    def representation(items):
        rep = f.add('IfcShapeRepresentation', body, s('Body'), s('Tessellation'), agg(items))
        return f.add('IfcProductDefinitionShape', '$', '$', agg([rep]))

    def thing(kind, name, story, items, extra=('.NOTDEFINED.',), enclosed=True):
        assert items, f'Missing exchange geometry for {name}'
        ref = f.root(kind, name, name, '$', place[story], representation(items), s(name), *extra)
        if enclosed:
            contents[story].append(ref)
        return ref

    def props(ref, name, values):
        attrs = [
            f.add('IfcPropertySingleValue', s(k), '$', 'IFCLABEL(' + s(v) + ')', '$')
            for k, v in values.items()
        ]
        pset = f.root('IfcPropertySet', name + '-pset', project + '_SourceStudy', agg(attrs))
        f.root('IfcRelDefinesByProperties', name + '-props', name + ' source evidence', agg([ref]), pset)

    def mesh(ob, story):
        me = ob.data
        me.calc_loop_triangles()
        vertices = [tuple(ob.matrix_world @ v.co) for v in me.vertices]
        return shape([(x, y, z - datum[story]) for x, y, z in vertices],
                     [tuple(t.vertices) for t in me.loop_triangles])

    opening_map = {o['id']: (e, o) for e in model['elevations'] for o in e['openings']}
    interior=model.get('interior')
    iw, idoor, ifixture, iporch, icover={},{},{},{},{}
    if interior:
        for story, floor in enumerate(interior['floors']):
            iw.update({'I-'+key:(story,w) for key,w in floor['walls'].items()})
            idoor.update({'I-'+d['id']:(story,d) for d in floor['doors']})
            ifixture.update({'I-'+o['id']:(story,o) for o in floor['fixtures']})
            iporch.update({'I-'+o['id']:story for o in floor['outdoors']})
            icover.update({'I-skirting-'+key:(story,'.SKIRTINGBOARD.') for key in floor['walls']})
            icover.update({'I-flooring-'+key:(story,'.FLOORING.') for key in floor['rooms']})
    tread_flights={t['id']:t['flight'] for t in interior['stairs']['treads']} if interior else {}
    roof_storeys = {r['name']:r['story'] for r in model.get('roofs', [])}
    if roof_storeys:
        roof_storeys['Porch roof'] = 0
    def roof_story(name):
        if roof_storeys:
            return roof_storeys[name]
        return 0 if name in ('Continuous entry roof','Rear patio roof','Inferred single-story rear roof') else 1
    roof_assemblies = sorted({run['roof'] for run in roof_interfaces},key=len,reverse=True)
    roof_covers = {run[k]: roof_story(run['roof'])
                   for run in roof_interfaces for k in ('fascia','soffit')}
    roof_walls = {run['wall']: roof_story(run['roof']) for run in roof_interfaces}
    objects = collections.defaultdict(list)
    for ob in sorted(scene.objects, key=lambda el: el.name):
        n = ob.name
        family = n.split(':', 1)[0]
        if family in iw:
            name,story,kind=family,iw[family][0],'IfcWall'
        elif family in idoor:
            name,story,kind=family,idoor[family][0],'IfcDoor'
        elif family in ifixture:
            name,story,kind=family,ifixture[family][0],ifixture[family][1]['ifcClass']
        elif family in icover:
            name,story,kind=family,icover[family][0],'IfcCovering'
        elif family in iporch:
            name,story,kind=family,iporch[family],'IfcSlab'
        elif family=='I-main-stair':
            name,story,kind='I-flight-'+str(tread_flights[n.split(':')[1]]),0,'IfcStairFlight'
        elif family=='I-main-guard':
            name,story,kind=family,1,'IfcRailing'
        elif match := re.match(r'^(L[01]:wall:\d+):', n):
            name, story, kind = match[1], int(n[1]), 'IfcWall'
        elif family in opening_map or family in ('garage-dormer', 'court-gable-light'):
            name = family
            story = opening_map[name][0]['story'] if name in opening_map else 1
            kind = 'IfcDoor' if name in opening_map and opening_map[name][1]['kind'] == 'door' else 'IfcWindow'
        elif n.startswith(('L0:', 'L1:', 'L0-', 'L1-')):
            name, story, kind = n, int(n[1]), 'IfcSlab' if ':slab' in n else 'IfcWall'
        elif n in roof_covers:
            name, story, kind = n, roof_covers[n], 'IfcCovering'
        elif n in roof_walls:
            name, story, kind = n, roof_walls[n], 'IfcWall' if not n.startswith('entry-canopy') else 'IfcCovering'
        elif n.startswith('entry-canopy') or n=='Continuous entry roof':
            name, story, kind = 'Continuous entry roof', 0, 'IfcRoof'
        elif parent := next((r for r in roof_assemblies if n==r or n.startswith(r+' ')),None):
            name, story, kind = parent, roof_story(parent), 'IfcRoof'
        elif n.startswith(('architectural-dormer-cap', 'dormer-', 'dormer:')):
            name, story, kind = 'Dormer envelope', 1, 'IfcRoof'
        elif 'roof' in n.lower() or 'rake' in n.lower() or n.startswith(('center-return', 'center-shed')):
            name, story, kind = n, 1, 'IfcRoof'
        elif n == 'shared-main-stair':
            name, story, kind = n, 0, 'IfcStair'
        else:
            name, story, kind = n, 0, 'IfcBuildingElementProxy'
        objects[name, story, kind].append(ob)

    refs = {}
    room_contents=collections.defaultdict(list)
    for (name, story, kind), obs in sorted(objects.items()):
        items = [mesh(ob, story) for ob in obs]
        if kind in ('IfcDoor', 'IfcWindow'):
            if name in idoor:
                _,o=idoor[name]
                width,height=o['widthFt'],o['heightFt']
            elif name in opening_map:
                _, o = opening_map[name]
                unit=o.get('projectingSash',o)
                width, height = unit['widthFt'], unit['heightFt']
            elif name == 'garage-dormer':
                d = model['dormer']
                width, height = d['glassWidthFt'], d['glassHeightFt']
            else:
                g = model['gableLight']
                width, height = g['x'][1] - g['x'][0], g['topFt'] - g['bottomFt']
            operation={'double':'.DOUBLE_DOOR_SINGLE_SWING.','bifold':'.DOUBLE_DOOR_FOLDING.'}
            extra = (real(height * FT), real(width * FT),
                     '.DOOR.' if kind == 'IfcDoor' else '.WINDOW.',
                     operation.get(o.get('operation'),'.NOTDEFINED.') if name in idoor else '.NOTDEFINED.', '$')
        elif kind=='IfcStairFlight':
            flight=int(name.rsplit('-',1)[1])
            sf=interior['stairs']['flights'][flight]
            rise=(model['levels'][1]['baseFt']-model['levels'][0]['baseFt'])/(len(tread_flights)+1)
            extra=(str(sf['steps']+int(flight==len(interior['stairs']['flights'])-1)),str(sf['steps']),real(rise*FT),'$','.WINDER.' if sf['kind']=='winder' else '.STRAIGHT.')
        elif name in icover:
            extra=(icover[name][1],)
        elif name in ifixture and kind=='IfcSanitaryTerminal':
            extra=('.'+{'sink':'SINK','vanity':'WASHHANDBASIN','wc':'TOILETPAN','tub':'BATH','shower':'SHOWER'}
                   [ifixture[name][1]['type']]+'.',)
        elif name in ifixture and kind=='IfcFurniture':
            extra=('.'+{'shelf':'SHELF','bed':'BED','sofa':'SOFA','table':'TABLE','stool':'CHAIR'}
                   .get(ifixture[name][1]['type'],'NOTDEFINED')+'.',)
        elif kind=='IfcFurnishingElement':
            extra=()
        else:
            extra = ('.NOTDEFINED.',)
        refs[name] = thing(kind, name, story, items, extra, enclosed=kind!='IfcStairFlight' and name not in ifixture)
        if name in ifixture:
            o=ifixture[name][1]
            room_contents[o['room']].append(refs[name])
            props(refs[name],name,{'FitoutType':o['type'],'Approach':o['approach'],'Room':o['room'],
                 'GeometryEvidence':'Publisher plan symbol and traced footprint; heights, finish and hardware schematic',
                 **({'BasinCount':str(o.get('basins',1))} if o['type'] in ('vanity','sink') else {}),
                 **({'TracedProfile':o['form']} if 'form' in o else {}),
                 **({'WorktopHost':'I-'+o['host']} if 'host' in o else {})})
        if name in model['panePatterns']:
            panes = sum(ob.name.startswith(name + ':lite:') for ob in obs)
            op=opening_map.get(name,({},{}))[1]
            props(refs[name], name, {'SourceConfidence': model['panePatterns'][name]['confidence'],
                                     'IndividualPanes': str(panes),
                                     **({'IndividualSashes':str(len(op['sashes']))} if 'sashes' in op else {}),
                                     **({'RoughOpeningWidthFeet':str(round(opening_map[name][1]['widthFt'],3)),
                                         'SashAssemblyWidthFeet':str(round(opening_map[name][1]['projectingSash']['widthFt'],3))}
                                        if name in opening_map and 'projectingSash' in opening_map[name][1] else {})})

    for run in roof_interfaces:
        for a, b in zip(('roof','fascia','soffit'),('fascia','soffit','wall')):
            key = run['run'] + ' ' + a + '-' + b
            f.root('IfcRelConnectsElements', key, key, '$', refs[run[a]], refs[run[b]])
    for name,(_,fixture) in ifixture.items():
        if host:=fixture.get('host'):
            f.root('IfcRelConnectsElements',name+'-worktop',name+' worktop host','$',refs['I-'+host],refs[name])

    for name, (e, o) in sorted(opening_map.items()):
        a, b, length = e['a'], e['b'], e['lengthFt']
        story = e['story']
        ux, uy = (b[0]-a[0])/length, (b[1]-a[1])/length
        ring = model['levels'][story]['outlineFt']
        sign = 1 if sum(p[0]*q[1]-q[0]*p[1] for p, q in zip(ring, ring[1:]+ring[:1])) > 0 else -1
        nx, ny = sign*uy, -sign*ux
        off, end = o['offsetFt'], o['offsetFt'] + o['widthFt']
        sill = e['bottomFt'] + o['sillFt']
        verts = [((a[0]+ux*t+nx*d)*FT, (a[1]+uy*t+ny*d)*FT, z*FT-datum[story])
                 for z in (sill, sill + o['heightFt'])
                 for t, d in ((off, -model['wallFt']), (end, -model['wallFt']), (end, 0), (off, 0))]
        tris = [(0,3,2),(0,2,1),(4,5,6),(4,6,7),(0,1,5),(0,5,4),
                (1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]
        if arch:=o.get('archProfile'):
            boundary=[(off,0),(end,0),*reversed(arch)]
            n=len(boundary)
            verts=[((a[0]+ux*t+nx*d)*FT,(a[1]+uy*t+ny*d)*FT,(sill+z)*FT-datum[story])
                   for d in (-model['wallFt'],0) for t,z in boundary]
            tris=[(0,i+1,i) for i in range(1,n-1)]+[(n,n+i,n+i+1) for i in range(1,n-1)]
            for i in range(n):
                j1=(i+1)%n;tris.extend(((i,j1,n+j1),(i,n+j1,n+i)))
            if sign>0:
                tris=[tuple(reversed(tri)) for tri in tris]
        void = thing('IfcOpeningElement', 'Rough opening ' + name, story,
                     [shape(verts, tris)], ('.OPENING.',), enclosed=False)
        f.root('IfcRelVoidsElement', 'void-' + name, 'Host ' + name, refs[f'L{story}:wall:{e["wall"]}'], void)
        f.root('IfcRelFillsElement', 'fill-' + name, 'Fill ' + name, void, refs[name])
    if interior:
        box_tris=[(0,3,2),(0,2,1),(4,5,6),(4,6,7),(0,1,5),(0,5,4),
                  (1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,0,4),(3,4,7)]
        def prism(ring,z,Z,story):
            if len(ring)==4:
                tris=box_tris
            else:
                from mathutils import Vector
                from mathutils.geometry import tessellate_polygon
                p=[Vector((x,y,0)) for x,y in ring];n=len(p)
                top=[[i if isinstance(i,int) else p.index(i) for i in tri] for tri in tessellate_polygon([p])]
                tris=[tuple(t[::-1]) for t in top]+[tuple(i+n for i in t) for t in top]
                for i in range(n):
                    k=(i+1)%n
                    tris.extend(((i,k,k+n),(i,k+n,i+n)))
            return shape([(x*FT,y*FT,v*FT-datum[story]) for v in (z,Z) for x,y in ring],tris)
        for name,(story,o) in idoor.items():
            _,w=iw['I-'+o['host']]
            a,b=w['a'],w['b']
            ux,uy=(b[0]-a[0])/w['lengthFt'],(b[1]-a[1])/w['lengthFt']
            lo=o['stationFt'];hi=lo+o['widthFt'];h=w['thicknessFt']/2
            ring=[(a[0]+ux*t-uy*d,a[1]+uy*t+ux*d) for t,d in ((lo,-h),(hi,-h),(hi,h),(lo,h))]
            v=thing('IfcOpeningElement','Interior rough opening '+name,story,
                    [prism(ring,w['baseFt'],w['baseFt']+o['heightFt'],story)],('.OPENING.',),enclosed=False)
            f.root('IfcRelVoidsElement','void-'+name,'Host '+name,refs['I-'+o['host']],v)
            f.root('IfcRelFillsElement','fill-'+name,'Fill '+name,v,refs[name])
            props(refs[name],name,{'ConnectingRooms':' / '.join(o['connects']),'Operation':o['operation']})
        st=interior['stairs'];x,y,X,Y=st['upperVoidFt'];z=model['levels'][1]['baseFt']
        v=thing('IfcOpeningElement','Stair slab opening',1,
                [prism([(x,y),(X,y),(X,Y),(x,Y)],z-model['slabFt'],z,1)],('.OPENING.',),enclosed=False)
        f.root('IfcRelVoidsElement','stair-void','Stair opening host',refs['L1:slab'],v)
        stair=f.root('IfcStair','stair-main','Main stair assembly','$',place[0],'$',s('main-stair'),
                     '.STRAIGHT_RUN_STAIR.' if len(st['flights'])==1 else '.QUARTER_WINDING_STAIR.')
        contents[0].append(stair)
        link('IfcRelAggregates','stair-flights',stair,
             [refs['I-flight-'+str(i)] for i in range(len(st['flights']))])
        for story,floor in enumerate(interior['floors']):
            lev=model['levels'][story]
            links=[]
            for key,room in floor['rooms'].items():
                rep=representation([prism(room['ring'],lev['baseFt'],lev['wallTopFt'],story)])
                sp=f.root('IfcSpace','room-'+key,key,'$',place[story],rep,s(room['name']),'.ELEMENT.','.INTERNAL.','$')
                links.append(sp)
                if room_contents[key]:
                    f.root('IfcRelContainedInSpatialStructure','room-fitout-'+key,'Room fixtures',agg(room_contents[key]),sp)
                props(sp,'room-'+key,{'ClearDimensionsFeet': ' x '.join(f'{q:.4f}' for q in room['dimensionsFt']),
                                      'Evidence':room['dimensionEvidence']})
            link('IfcRelAggregates','storey-spaces-'+str(story),storeys[story],links)
    for i, elements in enumerate(contents):
        f.root('IfcRelContainedInSpatialStructure', 'contents-' + str(i), 'Storey contents',
               agg(elements), storeys[i])
    props(building, 'building', {
        'Purpose': 'Reference model, not construction or survey documentation',
        'Source': 'Two registered originals and one oblique facade image',
        'Assumptions': 'Unseen elevations, depth, camera, materials and roof heights are study assumptions',
    })
    f.write(path)
