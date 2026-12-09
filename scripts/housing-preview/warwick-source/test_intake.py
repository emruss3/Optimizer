"""Run with: python module/test_intake.py Inputs"""
from pathlib import Path
import json,sys,tempfile
from intake import generate,svg,RECIPE
files=sorted(Path(sys.argv[1]).glob('*.jpg'))
baseline=generate(files)
assert baseline==generate(files[::-1]),'Input order must not change the output'
assert len(baseline['openings'])==34 and len(baseline['levels'])==2
by={o['id']:o for o in baseline['openings']}
def center(id):
 o=by[id];e=next(e for e in baseline['elevations'] if e['story']==o['story'] and e['wall']==o['wall'])
 return e['a'][1]-o['offsetFt']-o['widthFt']/2
assert abs(center('M-11-672')-center('U-3-681'))<1e-9
assert svg(baseline,0).count('data-popout=')==2
assert by['M-8-1062']['kind']=='door' and by['M-8-1062']['wall']==8
assert by['M-9-499']['kind']=='window' and by['M-9-499']['wall']==9
assert 'data-door-swing="plan-entry"' in svg(baseline,0)
assert not baseline['openingSourceConflicts']
assert [o['id'] for o in baseline['photoOnlyOpenings']]==['U-3-681']
with tempfile.TemporaryDirectory() as td:
 td=Path(td)
 changed=td/'changed.jpg';changed.write_bytes(files[0].read_bytes()+b'different')
 try:generate([changed,*files[1:]])
 except ValueError:pass
 else:raise AssertionError('Unreviewed image should be rejected')
 fixture=json.loads(RECIPE.read_text())
 fixture['photoMarks']['dormerFace'][2]-=12
 data=td/'narrower-dormer.json';data.write_text(json.dumps(fixture))
 narrower=generate(files,data)
 assert narrower['dormer']['faceSpanFt']<baseline['dormer']['faceSpanFt']
 assert narrower['levels']==baseline['levels'] and narrower['stair']==baseline['stair']
 fixture=json.loads(RECIPE.read_text())
 fixture['photoMarks']['livingLower'][2]-=6
 data=td/'narrower-living.json';data.write_text(json.dumps(fixture))
 changed_window=generate(files,data)
 changed_lower=next(o for o in changed_window['openings'] if o['id']=='M-11-672')
 assert changed_lower['widthFt']==by['M-11-672']['widthFt']
 assert changed_lower['projectingSash']['widthFt']<by['M-11-672']['projectingSash']['widthFt']
 assert svg(changed_window,0)!=svg(baseline,0)
 fixture=json.loads(RECIPE.read_text())
 fixture['facadeProfile']['entry']['canopyDepthFt']+=.33
 fixture['facadeProfile']['livingLower']['popoutDepthFt']+=.25
 fixture['photoMarks']['drivewayStations']['approachLeft'][2][0]+=14
 data=td/'added-depth.json';data.write_text(json.dumps(fixture))
 changed=generate(files,data)
 assert changed['portico']['depthFt']>.30+baseline['portico']['depthFt']
 assert changed['driveway']['pointsFt']!=baseline['driveway']['pointsFt']
 assert 'data-portico' in svg(changed,0)
 assert next(o for o in changed['openings'] if o['id']=='M-11-672')['projectionFt']>by['M-11-672']['projectionFt']
 assert baseline['levels']==changed['levels'] and baseline['stair']==changed['stair']
 fixture=json.loads(RECIPE.read_text())
 fixture['photoMarks']['entryBrickLintelPx'][1][1]+=6
 fixture['photoMarks']['entryBrickLintelPx'][0][0]+=4
 fixture['photoMarks']['livingRakeTailPx'][0]-=7
 data=td/'entry-and-rake-fit.json';data.write_text(json.dumps(fixture))
 moved=generate(files,data)
 assert moved['portico']['soffitFt']<baseline['portico']['soffitFt']
 assert moved['roofBays'][1][1]['y'][1]<baseline['roofBays'][1][1]['y'][1]
 assert moved['levels']==baseline['levels'] and moved['stair']==baseline['stair']
 assert svg(moved,0)!=svg(baseline,0)
 fixture=json.loads(RECIPE.read_text())
 quad=fixture['facadeProfile']['panePatterns']['M-3-292']['sourceQuadPx']
 quad[2][0]-=4;quad[3][0]-=4
 data=td/'flank-quad-fit.json';data.write_text(json.dumps(fixture))
 moved=generate(files,data)
 changed_flank=next(o for o in moved['openings'] if o['id']=='M-3-292')
 assert changed_flank['widthFt']==by['M-3-292']['widthFt']
 assert changed_flank['projectingSash']['widthFt']<by['M-3-292']['projectingSash']['widthFt']
 assert moved['levels']==baseline['levels'] and moved['stair']==baseline['stair']
 fixture=json.loads(RECIPE.read_text())
 for uv in fixture['facadeProfile']['panePatterns']['court-gable-light']['sourceQuadPx']:
  uv[0]+=3
 data=td/'gable-quad-fit.json';data.write_text(json.dumps(fixture))
 moved=generate(files,data)
 assert moved['gableLight']['x'][0]>baseline['gableLight']['x'][0]+.4
 assert moved['portico']['doorStoop']==baseline['portico']['doorStoop']
 assert moved['levels']==baseline['levels']
 # A real reference-profile edit must alter the relevant generated output,
 # not require a saved GLB or direct edits after generation.
print('PASS: input validation, reorder determinism, source-driven roof, entry, dormer and window changes')
