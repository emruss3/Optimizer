"""Build and audit a Gladeview study from the Lot 33 original photo and plans."""
import argparse, hashlib, json, math, subprocess
from pathlib import Path
from photo_fit import PhotoCamera
from roof_edges import fit_roof_edges
HERE=Path(__file__).resolve().parent

def edges(ring):return zip(ring,ring[1:]+ring[:1])
def area(ring):return abs(sum(x*Y-y*X for (x,y),(X,Y) in edges(ring)))/2
def inside(x,y,poly):return bool(sum((a[1]>y)!=(b[1]>y) and x<a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]) for a,b in edges(poly))%2)
def generate(paths,profile=HERE/'profile.json'):
 d=json.loads(profile.read_text())
 hashes={hashlib.sha256(p.read_bytes()).hexdigest() for p in map(Path,paths)}
 if hashes!=set(d['sources'].values()) or len(paths)!=3:
  raise ValueError('The three unchanged Lot 33 source JPGs are required')
 s=d['garageScale']['widthFt']/d['garageScale']['widthPx']
 a,b=d['mainCoordAnchor'];u,v=d['upperCoordAnchors']
 scale=[s,(437-a)*s/(v[0]-u[0])]
 def plan(k,p):
  x,y=p
  return [(x-a)*s,(b-y)*s] if k==0 else [(x-u[0])*scale[1],(u[1]-y)*scale[1]]
 levels=[];elev=[];opens=[];parts=[];labels=[]
 view=PhotoCamera(d['camera'])
 marks=d['photoMarks']
 bymark={ (0,2,'Study front'):'study',(1,2,'Bedroom 4 front'):'bedroom4',
          (1,4,'Storage front'):'storage',(1,6,'Bedroom 3 front'):'bedroom3'}
 for k,p in enumerate(d['levels']):
  ring=[plan(k,q) for q in p['outline']]
  levels.append(dict(id=p['id'],outlineFt=ring,baseFt=p['baseFt'],wallTopFt=p['wallTopFt'],grossStudySf=area(ring)))
  parts.append([[plan(k,q[:2]),plan(k,q[2:])] for q in p['partitions']])
  labels.append([[q[0],plan(k,q[1:])] for q in p['labels']])
  for i,(a0,b0) in enumerate(edges(ring)):
   A,B=p['outline'][i],p['outline'][(i+1)%len(ring)]
   axis=int(A[0]==B[0])
   wall=[]
   for ii,lo,hi,kind,name,sill,h in p['openings']:
    if ii!=i:continue
    station=abs(lo-A[axis])*scale[k];width=abs(hi-lo)*scale[k]
    id=f'G{k}-{i}-{lo}'
    mark=bymark.get((k,i,name))
    if mark:
     y=a0[1]-(5.8 if mark=='bedroom3' else .025)
     rays=[view.at(q,1,y) for q in marks[mark]]
     sill=max(p['baseFt']+.9,(rays[1][2]+rays[2][2])/2)-p['baseFt']
     h=min(p['wallTopFt']-.24,(rays[0][2]+rays[3][2])/2)-p['baseFt']-sill
    o=dict(id=id,kind=kind,offsetFt=station,widthFt=width,sillFt=sill,heightFt=h,wall=i,story=k,label=name,reference=mark)
    if mark:
     image_width=((rays[2][0]+rays[3][0])-(rays[0][0]+rays[1][0]))/2
     o.update(casingWidthFt=image_width)
    assert station>=0 and station+width<=math.dist(a0,b0)+.004 and sill+h<=p['wallTopFt']-p['baseFt']
    opens.append(o);wall.append(o)
   elev.append(dict(story=k,wall=i,a=a0,b=b0,lengthFt=math.dist(a0,b0),topFt=p['wallTopFt'],bottomFt=p['baseFt'],openings=sorted(wall,key=lambda o:o['offsetFt'])))
 # Ground at the garage slab; the exposed east masonry continues slightly below it.
 dr=[view.at(q,2,-.035)[:2] for q in marks['drive'][2:]]
 driveway=[[plan(0,(28,809))[0],plan(0,(28,809))[1]], [plan(0,(208,809))[0],plan(0,(208,809))[1]], *dr]
 stair0=plan(0,(175,495));stair1=plan(0,(235,413))
 patio=[plan(0,q) for q in [[327,161],[437,161],[437,48],[327,48]]]
 # Fit the visible four corners on level construction datums. Anchor the
 # working depths to the registered upper façade; depth itself is inferred.
 screen=next(e['a'][1] for e in elev if (e['story'],e['wall'])==(1,6))-5.8
 roof_marks=marks['leftRoof']
 left_roof={}
 for keys,depth in ((('eaveLeft','eaveMerge'),screen-.56),(('ridgeLeft','ridgeMerge'),screen+4.17)):
  height=sum(view.at(roof_marks[k],1,depth)[2] for k in keys)/2
  left_roof.update({k:view.at(roof_marks[k],2,height) for k in keys})
 if not (left_roof['eaveLeft'][0]<left_roof['ridgeLeft'][0]<left_roof['eaveMerge'][0]<left_roof['ridgeMerge'][0]):
  raise ValueError('Left roof photo landmarks are out of order')
 return dict(project='Gladeview',source=d['reference'],camera=d['camera'],photoMarks=marks,levels=levels,elevations=elev,
             openings=opens,partitions=parts,labels=labels,wallFt=.54,slabFt=.52,
             status='source-based-design-study',sourceNotes=d['stationNotes'],sourceHashes=d['sources'],
             panePatterns={},leftRoof=left_roof,roofEdges=fit_roof_edges(
                 view,marks['roofEdges'],plan(0,(233,809))[1],screen,left_roof,
                 {key:next(e['a'][1] for e in elev if (e['story'],e['wall'])==(1,wall))+.015
                  for key,wall in (('front',2),('rear',4))}),
             requiredRoofNames=['Garage clipped gable roof','Right front gable roof','Main long hipped roof',
                                'Back overlapping front gable roof','Main rear right hipped roof',
                                'Continuous entry roof','Inferred single-story rear roof','Rear patio roof'],
             stair={'x':stair0[0],'y':stair0[1],'widthFt':stair1[0]-stair0[0],'runFt':stair1[1]-stair0[1]},
             garage={'x0':0,'x1':plan(0,(233,809))[0],'y0':plan(0,(233,809))[1],'y1':plan(0,(233,557))[1]},
             driveway=driveway,patio=patio)
def drawings(j,out):
 def points(q):return ' '.join(f'{x:.5f},{-y:.5f}' for x,y in q)
 def line(a,b,attributes):
  return f'<line x1="{a[0]:.6f}" y1="{-a[1]:.6f}" x2="{b[0]:.6f}" y2="{-b[1]:.6f}" {attributes}/>'
 for k,f in enumerate(j['levels']):
  tags=[f'<polygon points="{points(f["outlineFt"])}" fill="#f1eae0" stroke="#28403a" stroke-width=".34"/>']
  if k==0:
   tags.append(f'<polygon points="{points(j["patio"])}" fill="#eee" stroke="#908a7d" stroke-width=".12"/>')
  for a,b in j['partitions'][k]:tags.append(line(a,b,'stroke="#36453e" stroke-width=".22"'))
  for e in j['elevations']:
   if e['story']!=k:continue
   a,b=e['a'],e['b'];L=e['lengthFt']
   for o in e['openings']:
    pp=lambda t:(a[0]+(b[0]-a[0])*t/L,a[1]+(b[1]-a[1])*t/L)
    tags.append(line(pp(o['offsetFt']),pp(o['offsetFt']+o['widthFt']),f'data-opening="{o["id"]}" data-kind="{o["kind"]}" stroke="white" stroke-width=".46"'))
    tags.append(line(pp(o['offsetFt']),pp(o['offsetFt']+o['widthFt']),'stroke="#5190a2" stroke-width=".22"'))
  t=j['stair'];x,y,w,l=[t[z] for z in ('x','y','widthFt','runFt')]
  tags.append(f'<polygon data-stair="shared" points="{points([(x,y),(x+w,y),(x+w,y+l),(x,y+l)])}" fill="#e0c8a7"/>')
  tags.extend(line((x,y+l*i/12),(x+w,y+l*i/12),'stroke="#694c32" stroke-width=".08"') for i in range(13))
  tags.extend(f'<text x="{p[0]:.4f}" y="{-p[1]:.4f}" text-anchor="middle" font-size=".86">{name}</text>' for name,p in j['labels'][k])
  tags.append(f'<text x="0" y="-64" font-size="1.9">GLADEVIEW / {f["id"].upper()} LEVEL</text>')
  (out/f'Gladeview-{f["id"]}-plan.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -67 47 82" font-family="sans-serif" fill="#28403a">'+''.join(tags)+'</svg>')
def main():
 p=argparse.ArgumentParser();p.add_argument('--inputs',nargs=3,type=Path,required=True);p.add_argument('--out',type=Path,required=True)
 p.add_argument('--render',action='store_true');p.add_argument('--width',type=int,default=1360);p.add_argument('--samples',type=int,default=52)
 a=p.parse_args();j=generate(a.inputs);out=a.out.resolve();out.mkdir(parents=True,exist_ok=False)
 (out/'Gladeview-geometry.json').write_text(json.dumps(j,indent=2)+'\n')
 drawings(j,out)
 with (out/'compile.log').open('w') as log:
  subprocess.run(['blender','-b','-t','4','--python-exit-code','1','--python',str(HERE/'model.py'),'--',str(out),str(a.width),str(a.samples),str(int(a.render))],check=True,stdout=log,stderr=subprocess.STDOUT)
 if a.render:
  from PIL import Image
  for name,width in (('Gladeview-render.jpg',a.width),('Gladeview-eye-height.jpg',min(a.width,960))):
   with Image.open(out/name) as view:
    if view.width!=width or view.height<16 or view.getbbox() is None:
     raise ValueError(f'Invalid rendered size/content: {name}: {view.size}')
 with (out/'roundtrip.log').open('w') as log:
  subprocess.run(['blender','-b','-t','4','--python-exit-code','1','--python',str(HERE/'roundtrip.py'),'--',str(out)],check=True,stdout=log,stderr=subprocess.STDOUT)
 print(f"Wrote coordinated source study with {len(j['openings'])} plan-hosted openings")
if __name__=='__main__':main()
