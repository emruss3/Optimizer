"""Blender geometry compiler. Reads only this run's canonical geometry JSON."""
import sys,json,math
from collections import defaultdict
from pathlib import Path
import bpy
sys.path.insert(0,str(Path(__file__).resolve().parent))
from intake import inside,edges
import surfaces
from glazing_layout import layout
from bim_ifc import write_scene
spec,out=map(Path,sys.argv[sys.argv.index('--')+1:])
j=json.loads(spec.read_text());m=.3048
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
colors={'stone':(.57,.49,.39),'roof':(.035,.040,.048),'trim':(.72,.65,.51),'siding':(.64,.59,.48),'metal':(.031,.032,.034),'glass':(.19,.23,.20),'plaster':(.76,.72,.65),'oak':(.39,.27,.17),'paving':(.31,.30,.27),'paver':(.40,.35,.30),'garagecoat':(.048,.048,.047)}
mats={}
for name,color in colors.items():
 mat=bpy.data.materials.new(name);mat.use_nodes=True
 bs=mat.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1)
 bs.inputs['Roughness'].default_value=.16 if name=='glass' else .7
 if name in surfaces.SCANS:surfaces.setup(mat,name)
 if name=='glass':
  bs.inputs['Base Color'].default_value=(.65,.71,.56,1)
  bs.inputs['Transmission Weight'].default_value=.84
  bs.inputs['Metallic'].default_value=0
  bs.inputs['Roughness'].default_value=.033
  bs.inputs['IOR'].default_value=1.495
 mats[name]=mat
batch=defaultdict(lambda:([],[]))
def patch(mat,verts,name=None):
 V,F=batch[name or mat,mat];k=len(V);V.extend(tuple(x*m for x in p) for p in verts);F.append(tuple(range(k,k+len(verts))))
def solid(mat,v,name=None,skip=()):
 V,F=batch[name or mat,mat];k=len(V);V.extend(tuple(x*m for x in p) for p in v)
 F.extend(tuple(k+i for i in f) for idx,f in enumerate(((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7))) if idx not in skip)
def rect(mat,x0,x1,y0,y1,z0,z1,name=None):
 if min(x1-x0,y1-y0,z1-z0)<1e-8:return
 solid(mat,[(x,y,z) for z in (z0,z1) for x,y in ((x0,y0),(x1,y0),(x1,y1),(x0,y1))],name)
def wallbox(mat,a,u,n,s,t,v,w,z,h,name=None):
 if min(t-s,w-v,h-z)<1e-8:return
 solid(mat,[(a[0]+u[0]*q+n[0]*d,a[1]+u[1]*q+n[1]*d,Z) for Z in (z,h) for q,d in ((s,v),(t,v),(t,w),(s,w))],name)
lev=j['levels'];rings=[l['outlineFt'] for l in lev];wall=j['wallFt']
sign=[-1 if sum(a[0]*b[1]-a[1]*b[0] for a,b in edges(r))<0 else 1 for r in rings]
for e in j['elevations']:
 i,L,A,B,Z,H=(e[k] for k in ('story','lengthFt','a','b','bottomFt','topFt'))
 u=[(B[0]-A[0])/L,(B[1]-A[1])/L];n=[sign[i]*u[1],-sign[i]*u[0]]
 def put(mat,s,t,v,w,z,h,name=None, split=True):
  if name and ':wall:' in name and v==-wall and w==0 and t-s>1e-8 and h-z>1e-8:
   # Wrap corners as mitered masonry instead of two touching square end
   # faces. There is no interior boundary face at a story corner.
   index=e['wall'];poly=rings[i];before=poly[index-1];after=poly[(index+2)%len(poly)]
   profile=e.get('topSlope') if abs(h-H)<1e-6 else None
   def height(y):
    if not profile:return h
    f=max(0,(y-profile['ridgeYFt'])/(profile['eaveYFt']-profile['ridgeYFt']))
    return min(h,profile['peakFt']+(profile['eaveFt']-profile['peakFt'])*f)
   if profile and split and abs(u[1])>.99:
    hy=profile['ridgeYFt']+(H-profile['peakFt'])*(profile['eaveYFt']-profile['ridgeYFt'])/(profile['eaveFt']-profile['peakFt'])
    q=(hy-A[1])/u[1]
    if s+1e-5<q<t-1e-5:
     put(mat,s,q,v,w,z,h,name,False)
     put(mat,q,t,v,w,z,h,name,False)
     return
   def normal(p,q):
    lg=math.dist(p,q)
    return (sign[i]*(q[1]-p[1])/lg,-sign[i]*(q[0]-p[0])/lg)
   at_start=abs(s)<1e-7;at_end=abs(t-L)<1e-7
   before_n=normal(before,A) if at_start else (0,0)
   after_n=normal(B,after) if at_end else (0,0)
   def point(q,side,adj=(0,0)):
    return (A[0]+u[0]*q+side*(n[0]+adj[0]),A[1]+u[1]*q+side*(n[1]+adj[1]))
   shape=(point(s,v,before_n),point(t,v,after_n),point(t,0),point(s,0))
   solid(mat,[(x,y,z if bottom else height(y)) for bottom in (True,False) for x,y in shape],name,
         ([3] if at_end else [])+([5] if at_start else []))
  else:wallbox(mat,A,u,n,s,t,v,w,z,h,name)
 prev=0
 p=f'L{i}:wall:{e["wall"]}:'
 for o in e['openings']:
  id=o['id'];s=o['offsetFt'];t=s+o['widthFt'];bot=Z+o['sillFt'];top=bot+o['heightFt'];d=o['projectionFt']
  put('stone',prev,s,-wall,0,Z,H,p+'segment-'+id)
  put('stone',s,t,-wall,0,Z,bot,p+'sill-'+id)
  put('stone',s,t,-wall,0,top,max(H,o.get('raisedHostTopFt',0)),p+'head-'+id)
  if 'raisedHostTopFt' in o:
   htop=o['raisedHostTopFt']
   put('stone',s-.33,s,-wall,0,H,htop,p+'raised-bay-left-'+id)
   put('stone',t,t+.33,-wall,0,H,htop,p+'raised-bay-right-'+id)
  host_end=t
  if unit:=o.get('projectingSash'):
   structural_s,structural_t=s,t
   s=unit['offsetFt'];t=s+unit['widthFt']
   for left,right in ((s,structural_s),(structural_t,t)):
    put('metal',left,right,.025,.155,bot+.04,top-.04,id+':boxed-sidelight-back')
   for left,right in ((structural_s,s),(t,structural_t)):
    put('siding',left,right,-.03,d-.13,bot,top,id+':recessed-jamb-closure')
  entry=j['portico']
  entry_leaf=id==entry['entryOpening']
  entry_fixed=id==entry['hostOpening']
  surface=-entry['glazingReview']['jambDepthFt'] if (entry_leaf or entry_fixed) else (d-.16 if d else -.22)
  door=o['kind']=='door';garage=(door and o['widthFt']>12)
  pattern=j['panePatterns'].get(id)
  if pattern:
   panes,bars=layout(s,t-s,bot,top-bot,pattern)
   for lite,a,b,c,q in panes:
    put('glass',a,b,surface-.06,surface+.015,c,q,id+':lite:'+lite)
   for kind,a,b,c,q in bars:
    slot='mullions' if kind=='meeting-stile' else 'sash-rows' if kind=='rail' else kind
    proud=.152 if kind!='muntin' else .105
    put('garagecoat' if kind=='solid' else 'metal',a,b,surface+.014,surface+proud,c,q,id+':'+slot)
  else:
   put('garagecoat' if garage else 'glass',s,t,surface-.06,surface+.015,bot,top,id+':infill')
  put('metal',s-.02,s+.105,surface,surface+.15,bot-.03,top+.03)
  put('metal',t-.105,t+.02,surface,surface+.15,bot-.03,top+.03)
  for z in (bot,top-.11):put('metal',s,t,surface,surface+.15,z,z+.11)
  if entry_leaf or entry_fixed:
   # A secondary inner rebate gives the opening a shadow line, not a
   # coplanar colored grid. Only the actual return leaf gets hardware.
   for u0,u1 in ((s,s+.133),(t-.133,t)):
    put('metal',u0,u1,surface-.05,-.023,bot,top,id+':rebated-jamb')
   put('metal',s,t,surface-.045,.028,bot,bot+.09,id+':threshold')
   if entry_leaf:
    height=bot+entry['glazingReview']['pullCenterAboveThresholdFt']
    half=entry['glazingReview']['pullLengthFt']/2
    u0=s+.265;u1=u0+.045
    put('metal',u0,u1,surface+.19,surface+.245,height-half,height+half,id+':bronze-pull')
    for mark in (height-half+.05,height+half-.05):
     put('metal',u0,u1,surface+.10,surface+.20,mark-.022,mark+.022,id+':pull-standoff')
  if garage:
   # Recessed, panelized overhead doors need more than flat black glazing.
   W=t-s;ht=top-bot
   for row in range(4):
    for col in range(4):
     a0=s+W*col/4+.095;a1=s+W*(col+1)/4-.095
     b0=bot+ht*row/4+.085;b1=bot+ht*(row+1)/4-.085
     put('metal',a0,a1,surface+.020,surface+.069,b0,b1,id+':raised-panels')
     put('garagecoat',a0+.105,a1-.105,surface+.065,surface+.091,b0+.101,b1-.101,id+':panel-faces')
     put('metal',a0,a1,surface+.068,surface+.092,b0+.023,b0+.054,id+':panel-lower-fillet')
  elif pattern:
   if id=='U-3-681':
    put('metal',s-.08,t+.08,-.23,.016,bot-.095,bot-.022,id+':sill-drip')
   elif not door:
    put('trim',s-.15,t+.15,-.03,max(.14,d+.075),bot-.14,bot-.02)
  else:
   sash=o.get('sash',{})
   count=sash.get('columns',3 if o['widthFt']>4.6 else 2)
   mw=sash.get('mullionFt',.108)
   for k in range(1,count):
    q=s+(t-s)*k/count;put('metal',q-mw*.5,q+mw*.5,surface+.014,surface+.151,bot,top,id+':mullions')
   if sash.get('rows'):
    for row in range(1,sash['rows']):
     z=bot+(top-bot)*row/sash['rows']
     put('metal',s,t,surface+.023,surface+.10,z-.025,z+.025,id+':sash-rows')
    put('metal',s-.08,t+.08,-.23,.016,bot-.095,bot-.022,id+':sill-drip')
   else:
    z=bot+(top-bot)*sash.get('railFraction',.64)
    put('metal',s,t,surface+.012,surface+.13,z-.049,z+.049,id+':transom')
    if sash and not door:
     for k in range(count):
      q=s+(t-s)*(k+.5)/count
      put('metal',q-.016,q+.016,surface+.026,surface+.063,z,top-.11,id+':glazing-bars')
     f=bot+(z-bot)*.52
     put('metal',s+.10,t-.10,surface+.018,surface+.058,f-.015,f+.015,id+':glazing-bars')
    put('trim',s-.15,t+.15,-.03,max(.14,d+.075),bot-.14,bot-.02)
  if q:=o.get('popout'):
   ext=q['sideTrimFt'];P=q['depthFt'];mat=q['finish'];bottom=Z+q['baseFt'];c=top+q['capFromOpeningHeadFt']
   # Closed stepped massing around the hosted opening, separate from trim:
   # four solid cladding panels, return depth, projected cap and a plinth.
   for u0,u1 in [(s-ext,s),(t,t+ext)]:put(mat,u0,u1,0,P,bottom,c,id+':popout')
   put(mat,s,t,0,P,bottom,bot-.02,id+':popout')
   put(mat,s,t,0,P,top+.02,c,id+':popout')
   put('trim',s-ext-.07,t+ext+.07,0,P+.11,bottom-.1,bottom+.12,id+':plinth')
   put('trim',s-ext-.065,t+ext+.065,-.025,q['capProjectionFt']-.06,c-.31,c-.16,id+':cap-neck')
   put('trim',s-ext-.12,t+ext+.12,-.02,q['capProjectionFt'],c-.17,c+.045,id+':cap')
   put('roof',s-ext-.16,t+ext+.16,0,q['capProjectionFt']+.075,c+.025,c+.135,id+':cap-flashing')
   put('metal',s-ext-.155,t+ext+.155,q['capProjectionFt']+.018,q['capProjectionFt']+.088,c-.03,c+.061,id+':cap-drip')
  prev=host_end
 if i==1 and e['wall']==1 and not e['openings']:
  split=j['centerRoof']['lapStartFt']
  put('stone',prev,L,-wall,0,Z,split,p+'stone-base')
  put('siding',prev,L,-wall,0,split,H,p+'center-cladding')
  put('trim',prev,L,-.015,.31,H-.47,H-.15,'center-eave-cornice')
  put('trim',prev,L,-.015,.39,H-.17,H-.04,'center-eave-drip')
 else:
  put('stone',prev,L,-wall,0,Z,H,p+'end' if e['openings'] else f'L{i}:wall:{e["wall"]}:end')
for i,parts in enumerate(j['partitions']):
 for k,(a,b) in enumerate(parts):
  d=math.dist(a,b);u=[(b[0]-a[0])/d,(b[1]-a[1])/d];n=[-u[1],u[0]]
  wallbox('plaster',a,u,n,0,d,-.17,.17,lev[i]['baseFt'],lev[i]['wallTopFt'],f'L{i}-traced-partition-{k}')
st=j['stair'];sx,sy,run,width,risers,rise=[st[k] for k in ('x','y','runFt','widthFt','risers','riseFt')]
def grid(poly,extra_x=(),extra_y=()):
 return [sorted(set(round(v,7) for v in (*[p[k] for p in poly],*ext))) for k,ext in enumerate((extra_x,extra_y))]
for i,poly in enumerate(rings):
 xs,ys=grid(poly,(sx,sx+run) if i else (), (sy,sy+width) if i else ())
 for x,X in zip(xs,xs[1:]):
  for y,Y in zip(ys,ys[1:]):
   a,b=(x+X)/2,(y+Y)/2
   if not inside(a,b,poly) or i and sx<a<sx+run and sy<b<sy+width:continue
   rect('oak',x,X,y,Y,lev[i]['baseFt']-j['slabFt'],lev[i]['baseFt'],f'L{i}:slab')
for k in range(risers):
 rect('oak',sx+run*k/risers,sx+run*(k+1)/risers,sy,sy+width,0,rise*(k+1)/risers,'shared-main-stair')
p=j['porch'];x=min(a[0] for a in p);X=max(a[0] for a in p);y=min(a[1] for a in p);Y=max(a[1] for a in p)
rect('paving',x,X,y,Y,-.44,0,'rear-porch')
for V in (y+.66,Y-.66):rect('stone',x+.15,x+.61,V-.26,V+.26,0,8.1,'rear-porch-pillars')
patch('roof',[(x-.22,y-.2,8.12),(x-.22,Y+.2,8.12),(X,Y+.2,9.76),(X,y-.2,9.76)],'rear-porch-roof')
# The brick portal is a recessed opening across a narrow projection.
# The small sloped shingle connector runs on the garage side, not over
# the whole recessed wall as a detached awning.
P=j['portico'];a,b=P['spanYFt'];x=P['wallXFt'];z=P['soffitFt'];r=P['sideReturnFt']
lo,hi=P['roofSpanYFt'];back,front=P['roofBackXFt'],P['roofFrontXFt']
glo,ghi=P['frontGlazingYFt']
rect('stone',back,front,lo,glo-.25,.0,z,'entry-return-left')
rect('stone',back,front,ghi+.12,hi,.0,z,'entry-return-right')
rect('stone',back,front,lo,hi,z,z+.83,'entry-canopy-soffit')
patch('roof',[(back,lo,z+1.09),(front,lo,z+.83),(front,hi,z+.83),(back,hi,z+1.09)],'entry-canopy-roof')
rect('roof',front-.085,front+.025,lo,hi,z+.79,z+.87,'entry-canopy-drip')
p,q,t=P['connectorEaveFt']
# A tied shingle plane and shallow drip join the right return to the garage.
ridge=(t[0]-.47,t[1]+1.95,t[2]+.42)
patch('roof',[p,q,t,ridge,(p[0],p[1]+1.85,p[2]+1.2)],'entry-connector-roof')
patch('roof',[p,q,(q[0],q[1],q[2]-.11),(p[0],p[1],p[2]-.11)],'entry-connector-drip')
patch('trim',[p,(p[0],p[1],p[2]-.18),(q[0],q[1],q[2]-.18),q],'entry-connector-fascia')
stoop=P['doorStoop'];sx0,sx1=stoop['spanXFt'];wy=stoop['wallYFt']
for k in range(3):
 thickness=stoop['depthFt']-k*.61
 rect('trim',sx0,sx1,wy-thickness,wy+.025,-.075+k*.08,-.01+k*.08,'entry-treads')
walk=P['courtWalkFt']
patch('paver',[(a,b,-.046) for a,b in reversed(walk)],'entry-court-walk')
poly=j['driveway']['pointsFt']
patch('paver',[(x,y,-.046) for x,y in reversed(poly)],'garage-court-pavers')
for a,b in edges(poly):
 patch('paving',[(a[0],a[1],-.046),(b[0],b[1],-.046),(b[0],b[1],-.115),(a[0],a[1],-.115)],'garage-court-paver-edge')
# Roof envelope over source walls. Profile changes are applied while building
# polygonal roof plates and gable closures, not to a previously exported GLB.
D=j['dormer'];G=j['gableLight'];dY=D['yardCenterFt'];hW=D['faceSpanFt']/2
dl,dr=D['cheekSpanYFt'];back,front=D['backXFt'],D['frontXFt']
def z_at(b,x,y):
 if b['axis']=='shed':
  a,c=b['x'];return b['eaveFt']+b['riseFt']*(c-x)/(c-a)
 p,q=b[b['axis']];mid=b.get('ridgeFt',(p+q)/2)
 v=x if b['axis']=='x' else y
 end,h=(p,b['eaveFt']) if v<mid else (q,b.get('rightEaveFt',b['eaveFt']))
 top=b['eaveFt']+b['riseFt']
 return top+(h-top)*min(1,abs(v-mid)/abs(end-mid))
bays=j['roofBays'];gg=bays[0][0]
def covers(b,x,y):return b['x'][0]-1e-6<=x<=b['x'][1]+1e-6 and b['y'][0]-1e-6<=y<=b['y'][1]+1e-6
bx=[v for l in bays for b in l for v in (*b['x'], *([b.get('ridgeFt',(b['x'][0]+b['x'][1])/2)] if b['axis']=='x' else []))]
by=[v for l in bays for b in l for v in (*b['y'], *([b.get('ridgeFt',(b['y'][0]+b['y'][1])/2)] if b['axis']=='y' else []))]
xs,ys=grid(rings[0]+rings[1],(*bx,*G['x'],back,front),(*by,dl,dr))
cells={}
for i,(x,X) in enumerate(zip(xs,xs[1:])):
 for k,(y,Y) in enumerate(zip(ys,ys[1:])):
  a,b=(x+X)/2,(y+Y)/2
  l=1 if inside(a,b,rings[1]) else 0 if inside(a,b,rings[0]) else None
  if l is None:continue
  options=[bb for bb in bays[l] if covers(bb,a,b)]
  chosen=max(options,key=lambda v:z_at(v,a,b),default=None)
  base=lev[l]['topFt'] if l else lev[l]['wallTopFt']
  if l==0 and 51.30<a<54.02 and -48.642<b<-33.18:
   # Slope the narrow roof strip into the stepped upper wall rather than
   # emitting a flat fallback plate across the living-gable front.
   f=lambda x,y,h=base: h+.32+max(0,53.9313-x)*.36
  else:
   f=lambda x,y,c=chosen,h=base:z_at(c,x,y) if c else h+.28
  cells[i,k]=(l,f,base,chosen and chosen['id']=='center-shed-return')
for (i,k),(l,f,base,is_connector) in cells.items():
 x,X=xs[i:i+2];y,Y=ys[k:k+2];verts=[(x,y),(X,y),(X,Y),(x,Y)]
 if not (l==0 and ((back<(x+X)/2<front and dl<(y+Y)/2<dr)
             or (front<(x+X)/2 and dl<(y+Y)/2<dr))):
  patch('roof',[(a,b,f(a,b)) for a,b in verts],'center-return-shingles' if is_connector else 'architectural-roof')
 for step,(p,q) in enumerate(edges(verts)):
  near=cells.get(((i,k-1),(i+1,k),(i,k+1),(i-1,k))[step])
  a,b=p;c,d=q;z,Z=f(a,b),f(c,d)
  if near is None:
   if l==0 and abs(b-G['y'])<1e-6 and abs(d-G['y'])<1e-6 and min(a,c)>G['x'][0]-1e-6 and max(a,c)<G['x'][1]+1e-6:
    patch('stone',[(a,b,base),(c,d,base),(c,d,G['bottomFt']),(a,b,G['bottomFt'])])
    patch('stone',[(a,b,G['topFt']),(c,d,G['topFt']),(c,d,Z),(a,b,z)])
   else:patch('siding' if is_connector else 'stone',[(a,b,base),(c,d,base),(c,d,Z),(a,b,z)],'center-shed-clad-return' if is_connector else None)
   length=math.hypot(c-a,d-b)
   tucked=j.get('tuckFacingFlashing') and l==0 and (
     (abs(a-53.9312977)<.005 and abs(c-53.9312977)<.005 and max(b,d)<-33.177)
     or (a>38 and c>38 and abs(b+48.6412214)<.005 and abs(d+48.6412214)<.005))
   if tucked:
    # Upper setback is a real recess in the floor plan. Keep its flashing
    # flush and hide the horizontal roof line alongside the gable at grade.
    patch('stone',[(a,b,z-.25),(c,d,Z-.25),(c,d,Z+.17),(a,b,z+.17)],'living-tucked-stone-eave')
    continue
   u,v=(d-b)*.34/length,-(c-a)*.34/length
   patch('roof',[(a,b,z),(c,d,Z),(c+u,d+v,Z),(a+u,b+v,z)],'architectural-roof')
   patch('trim',[(a+u,b+v,z),(c+u,d+v,Z),(c+u,d+v,Z-.15),(a+u,b+v,z-.15)],'fascia')
  elif is_connector and near[0]==l and not near[3] and (z+Z)>near[1](a,b)+near[1](c,d)+.02:
   patch('siding',[(a,b,near[1](a,b)),(c,d,near[1](c,d)),(c,d,Z),(a,b,z)],'center-shed-lapped-fascia')
   patch('trim',[(a,b,z),(c,d,Z),(c,d,Z-.18),(a,b,z-.18)],'center-shed-cornice')
  elif near[0]!=l or max(abs(z-near[1](a,b)),abs(Z-near[1](c,d)))>1e-6:
   if (z+Z)>near[1](a,b)+near[1](c,d)+.00002:
    low=max(base,near[1](a,b)) if near[0]!=l else near[1](a,b)
    Low=max(base,near[1](c,d)) if near[0]!=l else near[1](c,d)
    patch('stone',[(a,b,low),(c,d,Low),(c,d,Z),(a,b,z)])
g0,g1=G['x']
p0,q0=G['bottomFt'],G['topFt']
panes,bars=layout(g0,g1-g0,p0,q0-p0,j['panePatterns']['court-gable-light'])
gy0=G['y'];recess=G['recessFt']
for lite,a,b,c,d in panes:rect('glass',a,b,gy0+recess,gy0+recess+.045,c,d,'court-gable-light:lite:'+lite)
for name,a,b,c,d in bars:rect('metal',a,b,gy0+recess-.055,gy0+recess+.014,c,d,'court-gable-light:'+name)
for x in (g0,g1):rect('metal',x-.094,x+.094,gy0-.012,gy0+recess+.033,p0,q0,'court-gable-light:frame')
for z in (p0,q0):rect('metal',g0,g1,gy0-.015,gy0+recess+.034,z-.084,z+.084,'court-gable-light:frame')
rect('trim',g0-.14,g1+.14,gy0-.18,gy0+recess+.047,p0-.16,p0-.035,'court-gable-light:sill')
# Prominent street-facing gable rakes. The upper gable at the step in
# floor plates has a neighbor below, so an outer-cell-only fascia misses it.
def rake(mat,name,A,B,width,depth):
 xa,ya,za=A;xb,yb,zb=B
 dx,dy=xb-xa,yb-ya;L=math.hypot(dx,dy)
 if L<1e-7:return
 u,v=dy/L*width,-dx/L*width
 patch(mat,[(xa,ya,za),(xb,yb,zb),(xb+u,yb+v,zb),(xa+u,ya+v,za)],name)
 patch(mat,[(xa+u,ya+v,za),(xb+u,yb+v,zb),(xb+u,yb+v,zb-depth),(xa+u,ya+v,za-depth)],name)
live=next(b for b in bays[1] if b['id']=='living-gable')
lx=max(p[0] for p in rings[1]);ll,lr=live['y'];lm=live['ridgeFt']
tail0=live['frontTailStartsYFt']
patch('roof',[(lx-3.3,tail0,z_at(live,lx,tail0)),(lx+.44,tail0,z_at(live,lx,tail0)),
              (lx+.44,lr,z_at(live,lx,lr)),(lx-3.3,lr,z_at(live,lx,lr))],'living-entry-rake-tail-roof')
patch('stone',[(lx-.05,tail0,z_at(live,lx,tail0)),(lx-.05,lr,z_at(live,lx,lr)),
               (lx-.05,lr,lev[0]['wallTopFt']),(lx-.05,tail0,lev[0]['wallTopFt'])],'living-tail-masonry-return')
# The source has a closed side return at the rake/connector seam.
# Fold masonry back to the parent roof to avoid a small open black slit.
patch('stone',[(lx,tail0,z_at(live,lx,tail0)),(lx-3.35,tail0,z_at(live,lx,tail0)),
               (lx-3.35,tail0,13.9),(lx,tail0,13.9)],'living-rake-closure')

for y,Y in ((ll,lm),(lm,lr)):
 A=(lx,y,z_at(live,lx,y));B=(lx,Y,z_at(live,lx,Y))
 rake('roof','living-front-rake',A,B,.44,.15)
 rake('trim','living-front-bargeboard',(A[0],A[1],A[2]-.15),(B[0],B[1],B[2]-.15),.31,.17)
gy=G['y'];lgr=min(p[0] for p in rings[0] if abs(p[1]-gy)<.01);rgr=max(p[0] for p in rings[0] if abs(p[1]-gy)<.01)
rg=gg['ridgeFt']
for x,X in ((lgr,rg),(rg,rgr)):
 A=(x,gy,z_at(gg,x,gy));B=(X,gy,z_at(gg,X,gy))
 rake('roof','garage-front-rake',A,B,.47,.15)
 rake('trim','garage-front-bargeboard',(A[0],A[1],A[2]-.15),(B[0],B[1],B[2]-.15),.36,.15)
# Dormer cheeks, shallow apron and continuous hood. The face and glazing
# widths come from the garage-eave and dormer landmarks in the source image.
cap=D['capTopFt'];roof_front=D['apronBottomFt'];roof_back=z_at(gg,back,dl)
gl,gr=dY-D['glassWidthFt']/2,dY+D['glassWidthFt']/2
gs,gh=D['glassSillFt'],D['glassHeadFt']
assert gs>roof_front+.12,(gs,roof_front)
skirt_x,skirt_z=D['skirtXFt'],D['skirtEaveFt']
# Make the continuous shingles below the dormer real sloped geometry.
# Valleys taper the skirt into the original garage roof outside the cheeks.
edge0,edge1=dl-.38,dr+.27
patch('roof',[(front,edge0,roof_front),(skirt_x,edge0,skirt_z),
              (skirt_x,edge1,skirt_z),(front,edge1,roof_front)],'dormer-shingle-skirt')
rect('trim',skirt_x-.18,skirt_x+.07,edge0,edge1,skirt_z-.22,skirt_z-.07,'dormer-skirt-fascia')
rect('roof',skirt_x-.085,skirt_x+.09,edge0,edge1,skirt_z-.069,skirt_z+.04,'dormer-skirt-drip')

back_cap=cap+(front-back)*D['shedSlope']
for b in (dl,dr):
 patch('siding',[(back,b,min(roof_back,back_cap-.04)),(front,b,roof_front),(front,b,cap-.12),(back,b,back_cap-.03)],'dormer-cheeks')
patch('roof',[(back-.19,dl-.44,back_cap+.03),(front+.61,dl-.44,cap),(front+.61,dr+.44,cap),(back-.19,dr+.44,back_cap+.03)],'architectural-dormer-cap')
rect('trim',front-.14,front+.58,dl-.42,dr+.42,cap-.28,cap-.07,'dormer-eave-fascia')
rect('roof',front+.45,front+.63,dl-.45,dr+.45,cap-.085,cap+.009,'dormer-eave-drip')
rect('siding',front-.13,front,dl,dr,roof_front,gs,'dormer-apron')
rect('trim',front-.13,front+.12,dl,dr,gh,cap-.08,'dormer-head')
rect('trim',front-.15,front+.18,dl,gl,gs,gh,'dormer-left-jamb')
rect('trim',front-.15,front+.18,gr,dr,gs,gh,'dormer-right-jamb')
panes,bars=layout(gl,gr-gl,gs,gh-gs,j['panePatterns']['garage-dormer'])
for lite,a,b,c,d in panes:rect('glass',front-.11,front-.04,a,b,c,d,'garage-dormer:lite:'+lite)
for name,a,b,c,d in bars:
 rect('metal',front-.025,front+(.106 if name=='meeting-stile' else .073),a,b,c,d,'garage-dormer:'+name)
for y in (gl,gr):rect('metal',front-.035,front+.083,y-.071,y+.071,gs,gh,'garage-dormer:perimeter')
for z in (gs,gh):rect('metal',front-.035,front+.083,gl,gr,z-.064,z+.064,'garage-dormer:perimeter')
rect('trim',front-.12,front+.24,dl-.06,dr+.06,gs-.14,gs-.07,'dormer-sill')
for (name,mat),(v,f) in batch.items():
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(v,[],f);mesh.update()
 if mat in surfaces.SCANS:surfaces.uv_mesh(mesh,mat)
 ob=bpy.data.objects.new(name,mesh);sc.collection.objects.link(ob);mesh.materials.append(mats[mat])
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB')
write_scene(out.with_name('Warwick-model.ifc'),j,sc)
print('Generated GLB from canonical source geometry only.')
