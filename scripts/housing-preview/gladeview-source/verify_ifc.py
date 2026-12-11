"""Check relationship integrity and canonical opening dimensions in the IFC exchange."""
import re


def check(path, model, roof_interfaces=()):
    rows = {}
    for line in path.read_text().splitlines():
        if match := re.fullmatch(r'#(\d+)=(\w+)\((.*)\);', line):
            number, kind, args = match.groups()
            assert number not in rows
            rows[number] = kind, args
    for kind, args in rows.values():
        bare = re.sub(r"'(?:[^']|'')*'", '', args)
        assert set(re.findall(r'#(\d+)', bare)) <= rows.keys(), kind

    def by_type(kind):
        return {k: a for k, (t, a) in rows.items() if t == kind}

    def product_id(uid):
        return rows[uid][1].split("'")[3]

    def links(kind):
        return [re.findall(r'#(\d+)', a) for a in by_type(kind).values()]

    guids = [a[1:23] for t, a in rows.values()
             if re.match(r"'[0-3][0-9A-Za-z_$]{21}'", a)]
    assert len(set(guids)) == len(guids)
    assert len(by_type('IFCBUILDINGSTOREY')) == len(model['levels']) == 2
    voids = {void: wall for wall, void in links('IFCRELVOIDSELEMENT')}
    fills = {fill: void for void, fill in links('IFCRELFILLSELEMENT')}
    products = {product_id(k): k for k in fills}
    detail=model.get('interior')
    doors=[o for floor in detail['floors'] for o in floor['doors']] if detail else []
    n=len(model['openings'])
    assert len(fills) == len(products) == n+len(doors)
    assert len(voids) == len(fills)+int(bool(detail))
    for e in model['elevations']:
        for o in e['openings']:
            id = o['id']
            fill, void = products[id], fills[products[id]]
            assert product_id(void) == 'Rough opening ' + id
            assert product_id(voids[void]) == f'L{e["story"]}:wall:{e["wall"]}'
            kind, args = rows[fill]
            assert kind == ('IFCDOOR' if o['kind'] == 'door' else 'IFCWINDOW')
            parts = args.split(',')
            h, w = map(float, parts[-5:-3])
            unit=o.get('projectingSash',o)
            assert abs(h-unit['heightFt']*.3048) < 1e-6 and abs(w-unit['widthFt']*.3048) < 1e-6
    if detail:
        for door in doors:
            key='I-'+door['id'];fill=products[key];void=fills[fill]
            assert product_id(voids[void])=='I-'+door['host']
            kind,args=rows[fill]
            assert kind=='IFCDOOR'
            h,w=map(float,args.split(',')[-5:-3])
            assert abs(w-door['widthFt']*.3048)<1e-6 and abs(h-door['heightFt']*.3048)<1e-6
            if enum:={'double':'.DOUBLE_DOOR_SINGLE_SWING.','bifold':'.DOUBLE_DOOR_FOLDING.'}.get(door['operation']):
                assert args.split(',')[-2]==enum
        assert [(product_id(a),product_id(b)) for b,a in voids.items() if b not in fills.values()]==[('L1:slab','Stair slab opening')]
        assert len(by_type('IFCSPACE'))==sum(len(floor['rooms']) for floor in detail['floors'])
        assert len(by_type('IFCSTAIRFLIGHT'))==len(detail['stairs']['flights'])
        room_members={}
        for group in links('IFCRELCONTAINEDINSPATIALSTRUCTURE'):
            if rows[group[-1]][0]=='IFCSPACE':
                room_members.update((product_id(q),(product_id(group[-1]),rows[q][0])) for q in group[:-1])
        items=[f for floor in detail['floors'] for f in floor['fixtures']]
        assert room_members=={'I-'+o['id']:(o['room'],o['ifcClass'].upper()) for o in items}
    roof_ids = {product_id(k) for k in by_type('IFCROOF')}
    assert set(model['requiredRoofNames']) <= roof_ids
    if roof_interfaces:
        assert roof_ids == {run['roof'] for run in roof_interfaces}
    connected = {(product_id(a), product_id(b)) for a,b in links('IFCRELCONNECTSELEMENTS')}
    expected = {(run[a],run[b]) for run in roof_interfaces
                for a,b in zip(('roof','fascia','soffit'),('fascia','soffit','wall'))}
    assert expected <= connected
    if detail:
        assert {('I-'+o['host'],'I-'+o['id']) for o in items if 'host' in o}<=connected
    cover_ids = {product_id(k) for k in by_type('IFCCOVERING')}
    assert {run[k] for run in roof_interfaces for k in ('fascia','soffit')} <= cover_ids
    assert len(by_type('IFCSTAIR')) == 1
    return {'storeys':2, 'hostedOpenings':n, 'roofObjects':len(roof_ids),
            'roofInterfaceLinks':len(expected),
            **({'interiorDoors':len(doors),'upperSlabVoids':1,'spaces':len(by_type('IFCSPACE')),
                'spaceContainedFixtures':len(room_members),'hostedSinkConnections':sum('host' in o for o in items)} if detail else {}),
            'tessellatedRepresentations':len(by_type('IFCSHAPEREPRESENTATION'))}
