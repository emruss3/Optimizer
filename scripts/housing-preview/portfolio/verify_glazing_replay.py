"""Gate a glazing replay with independent plan and physical-glass probes."""
import argparse
import json
from pathlib import Path


def load(path):
    return json.loads(path.read_text())


def schedule_key(row):
    return row['slug']


def opening_signature(item):
    return sorted((a['i'],a['index'],a.get('accessory',''),a['kind'],a.get('axis','x'),
                   a['x1'],a['x2'],a['y'],a['z'],a['height'],a['side'])
                  for a in item['openings'])


def verify(pre, after, hits, glass):
    before={schedule_key(row):row for row in pre}
    assert before.keys()=={schedule_key(row) for row in after}, 'Portfolio scope changed'
    for row in after:
        slug=row['slug']
        key=f"{slug}-v{row['revision']}"
        assert row['conditionedSf']==before[slug]['conditionedSf'], f'{key} area'
        assert row['storyCount']==before[slug]['storyCount'], f'{key} stories'
        assert opening_signature(row)==opening_signature(before[slug]), f'{key} opening registration'
        probe=hits[key]
        glazing=glass[key]
        assert probe['sha256']==glazing['modelSha256']==row['sha256'], f'{key} model identity'
        assert probe['seen']==probe['openingCount']==row['openingCount'] and not (
            probe['review'] or probe['partial']), f'{key} opening count'
        expected={(a['i'],a['index']) for a in row['openings']
                  if a['kind']=='window' and a['side']=='front'}
        assert expected=={(w['i'],w['index']) for w in glazing['streetWindows']}, f'{key} glass station coverage'
        for w in glazing['streetWindows']:
            label=f"{key} level {w['i']+1} window {w['index']+1}"
            assert w['glassHits'] and w['transmissiveHits']/w['glassHits']>=.80, f'{label} transmissive'
            assert not w['opaqueBackingHits'], f'{label} opaque backing'
        print(key,probe['seen'],'openings',len(expected),'street glazing stations')


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('before',type=Path)
    cli.add_argument('after',type=Path)
    cli.add_argument('aperture_receipt',type=Path)
    cli.add_argument('glazing_receipt',type=Path)
    args=cli.parse_args()
    verify(*(load(p) for p in (args.before,args.after,args.aperture_receipt,args.glazing_receipt)))
