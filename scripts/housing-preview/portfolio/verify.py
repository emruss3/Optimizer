"""Verify that the selected geometry actually exists in each revised GLB."""
import hashlib
import json
import pathlib
import struct
import sys

root = pathlib.Path(sys.argv[1])
checks = {
    'br01': (('Lockwood door glass in cut opening', 'Lockwood sidelight', 'Lockwood separate transom glass',
              'Lockwood lever', 'Lockwood stone threshold', 'Lockwood living gable cap west'),
             ('Central entry gable front window glazing.002',)),
    'mj01': (('Dogwood bay 1 recessed jamb lining', 'Dogwood bay 2 recessed header',
              'Dogwood bay 1 compression seal', 'Dogwood bay 2 sectional panel',
              'Dogwood bonded ashlar side return', 'Dogwood garage gable cap west'),
             ('Occupied garage wing front garage face', 'Occupied garage wing front garage face.001')),
    'fr01': (('Conar west clipped gallery deck', 'Conar east clipped gallery deck',
              'Conar single return gallery deck', 'Conar gallery-to-gable valley lining',
              'Conar portico ridge cap west', 'Conar return gallery end cap',
              'Conar continuous bonded gallery plinth', 'Conar return porch head block',
              'Conar solid-profile porch stair'),
             ('Deep front gallery shed', 'Return gallery at the corner shed',
              'Deep front gallery slab', 'Return gallery at the corner slab')),
    'fr02': (('Hardeman porch headwall vertical counterflashing', 'Hardeman full-width front gutter bottom',
              'Hardeman full-width front end cap', 'Hardeman closed side fascia return',
              'Hardeman intermediate porch landing', 'Hardeman solid-profile porch stair',
              'Hardeman door glass in cut opening'), ('Traditional two-story square front window glazing',)),
}

def read(path):
    data = path.read_bytes()
    magic, ver, total, size, kind = struct.unpack_from('<4sIII4s', data)
    if (magic, ver, total, kind) != (b'glTF', 2, len(data), b'JSON'):
        raise ValueError(f'Broken GLB: {path}')
    return data, json.loads(data[20:20+size])

def names(model):
    return {n.get('name','') for n in model['nodes'] if 'mesh' in n}

def bounds(model):
    points=[]
    for mesh in model['meshes']:
        for primitive in mesh['primitives']:
            a=model['accessors'][primitive['attributes']['POSITION']]
            points.extend((a['min'],a['max']))
    return points

results = {}
for slug,(required, removed) in checks.items():
    location = root / slug
    _, old_model = read(location/'building.glb')
    revised_data, model = read(location/'revision-2.glb')
    nodes=names(model)
    for label in required:
        assert label in nodes, (slug, 'missing', label)
    for label in removed:
        assert label in names(old_model) and label not in nodes, (slug, 'unresolved', label)
    for unexpected in ('Street camera', 'Raking afternoon sun', 'asphalt', 'grass'):
        assert not any(n.startswith(unexpected) for n in nodes), (slug,'site leaked into building',unexpected)
    assert bounds(model) and len(nodes) > 200
    results[slug]={'nodes':len(nodes),'sha256':hashlib.sha256(revised_data).hexdigest(),
                   'modeled_details':list(required)}
print(json.dumps(results,indent=2))
