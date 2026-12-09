"""Fast checks that photo work cannot move the plan openings or stair."""
import sys,json,tempfile,math
from pathlib import Path
from intake import generate
from landscape import grade,fall_direction
from photo_fit import PhotoCamera
p=Path(sys.argv[1]);files=sorted(p.glob('Gladeview-*.jpg'))
a=generate(files);b=generate(files[::-1])
assert a==b
assert len(a['levels'])==2 and len(a['openings'])==15
def get(a,label):return next(o for o in a['openings'] if o['label']==label)
d=get(a,'Front swing door')
assert (d['story'],d['wall'],d['widthFt'])==(0,2,34*16/180)
assert math.isclose(get(a,'Garage overhead')['widthFt'],16)
cam=PhotoCamera(a['camera'])
shadow=a['photoMarks']['eastLawnShadow']
dx,dy,dz=fall_direction(cam,shadow)
assert dx>0 and dy<0 and dz==-1 and math.isclose(math.hypot(dx,dy),.445)
assert grade(11.8,0)<grade(11.8,-14)<grade(5,0)
with tempfile.TemporaryDirectory() as name:
 f=Path(name)/'profile.json'
 p=json.loads(Path(__file__).with_name('profile.json').read_text())
 p['photoMarks']['study'][0][1]-=4;p['photoMarks']['study'][3][1]-=4
 p['photoMarks']['leftRoof']['ridgeLeft'][1]-=4;f.write_text(json.dumps(p))
 moved=generate(files,f)
 assert moved['levels']==a['levels'] and moved['stair']==a['stair']
 assert get(moved,'Study front')['heightFt']>get(a,'Study front')['heightFt']
 assert moved['leftRoof']['ridgeLeft'][2]>a['leftRoof']['ridgeLeft'][2]
 assert moved['leftRoof']['eaveLeft']==a['leftRoof']['eaveLeft']
 for before,after in zip(a['openings'],moved['openings']):
  assert all(before[k]==after[k] for k in ('id','offsetFt','widthFt','wall','story'))
 p['photoMarks']['eastLawnShadow'][1][0]-=3
 f.write_text(json.dumps(p));relit=generate(files,f)
 assert relit['elevations']==moved['elevations'] and relit['leftRoof']==moved['leftRoof']
 assert fall_direction(cam,relit['photoMarks']['eastLawnShadow'])!=(dx,dy,dz)
 p['photoMarks']['roofEdges']['garage']['inner'][1][1]+=2
 f.write_text(json.dumps(p));trim=generate(files,f)
 assert trim['openings']==relit['openings'] and trim['levels']==relit['levels']
 assert trim['roofEdges']['garage']['top']==relit['roofEdges']['garage']['top']
 assert trim['roofEdges']['garage']['inner']!=relit['roofEdges']['garage']['inner']
print('PASS plan registration, opening stations, source order independence, and separation from shadow calibration')
