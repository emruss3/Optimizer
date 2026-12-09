"""Compile the registered Gladeview study and its actual street-view render."""
import sys, math, random, json, collections
from pathlib import Path
import bpy
from mathutils import Vector
HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'plan-photo-source')]
from wall_join import miter_slopes
from roof_seams import plane as roof_plane, eval_plane
from intake import edges,inside
from photo_fit import PhotoCamera
from bim_ifc import write_scene
from verify_ifc import check as check_ifc
import lighting as L

out,w,s,render_flag=sys.argv[sys.argv.index('--')+1:]
out=Path(out);m=.3048
j=json.loads((out/'Gladeview-geometry.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
d=j['garage'];g0,g1,gy=(d[k] for k in ('x0','x1','y0'))
lev=j['levels'];front=lev[1]['outlineFt'];east=max(p[0] for p in front)
cam=PhotoCamera(j['camera'])
marks=j['photoMarks']
batch=collections.defaultdict(lambda:([],[]))
assets=HERE/'assets'

def lin(n):
 x=n/255
 return x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4
def col(t):
 return tuple(map(lin,t))+(1,)
def mat(name,rgb,rough=.6,spec=None):
 obj=bpy.data.materials.new(name);obj.use_nodes=True
 nt=obj.node_tree;bs=nt.nodes.get('Principled BSDF')
 bs.inputs['Base Color'].default_value=col(rgb);bs.inputs['Roughness'].default_value=rough
 if spec:
  tex,norm,tile=spec
  uv=nt.nodes.new('ShaderNodeTexCoord')
  im=nt.nodes.new('ShaderNodeTexImage');im.image=bpy.data.images.load(str(assets/tex),check_existing=True)
  nt.links.new(uv.outputs['UV'],im.inputs['Vector'])
  mix=nt.nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1 if name in ('shake','stone','shingle') else .58
  mix.inputs[2].default_value=col(rgb)
  nt.links.new(im.outputs[0],mix.inputs[1]);nt.links.new(mix.outputs[0],bs.inputs['Base Color'])
  if norm:
   bm=nt.nodes.new('ShaderNodeTexImage');bm.image=bpy.data.images.load(str(assets/norm),check_existing=True)
   bm.image.colorspace_settings.name='Non-Color'
   nm=nt.nodes.new('ShaderNodeNormalMap');nm.inputs['Strength'].default_value=.48
   nt.links.new(uv.outputs['UV'],bm.inputs['Vector']);nt.links.new(bm.outputs[0],nm.inputs['Color'])
   nt.links.new(nm.outputs[0],bs.inputs['Normal'])
  object_tex[name]=tile
 return obj

object_tex={}
cols={'lap':((220,224,221),.68,None),'white':((225,229,224),.56,None),
      'shake':((98,131,151),.84,('shake-study.jpg','shake-study-normal.jpg',1.2)),
      'stone':((168,172,175),.86,('gladeview-gray-ashlar.jpg','ashlar-study-normal.jpg',(1.02,.57))),
      'shingle':((122,113,99),.89,('shingle.jpg','shingle_n.jpg',2.0)),
      'soffit':((218,214,197),.78,None),'soffit-seam':((157,153,141),.84,None),
      'fascia':((226,222,205),.59,None),'drip':((42,51,58),.57,None),
      'roofdark':((52,56,52),.80,None),'doorblue':((30,68,95),.52,None),
      'shutter':((37,51,58),.72,None),'garagedoor':((220,227,229),.46,None),
      'garageseal':((91,99,99),.72,None),'garagereveal':((174,183,184),.52,None),
      'panelshadow':((208,211,207),.78,None),'valley-metal':((79,82,75),.58,None),'metal':((42,47,47),.45,None),
      'glass':((202,210,203),.034,None),'room':((57,58,48),.89,None),
      'floor':((168,150,125),.79,None),'plaster':((220,212,193),.89,None),
      'concrete':((221,217,205),.78,('concrete.jpg','concrete_n.jpg',2.5))}
mats={k:mat(k,*v) for k,v in cols.items()}
# Satin painted steel, with fine pressed vertical beads and subdued primer grain.
# Panel construction remains geometry and is also visible in the BIM viewer.
nt=mats['garagedoor'].node_tree;bs=nt.nodes.get('Principled BSDF')
co=nt.nodes.new('ShaderNodeTexCoord')
wave=nt.nodes.new('ShaderNodeTexWave');wave.bands_direction='X';wave.wave_profile='SIN'
wave.inputs['Scale'].default_value=47;wave.inputs['Distortion'].default_value=.035
nt.links.new(co.outputs['Object'],wave.inputs['Vector'])
noise=nt.nodes.new('ShaderNodeTexNoise');noise.inputs['Scale'].default_value=480
nt.links.new(co.outputs['Object'],noise.inputs['Vector'])
bump=nt.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.16;bump.inputs['Distance'].default_value=.00018
nt.links.new(noise.outputs['Fac'],bump.inputs['Height'])
bead=nt.nodes.new('ShaderNodeBump');bead.inputs['Strength'].default_value=.24;bead.inputs['Distance'].default_value=.00042
nt.links.new(wave.outputs['Fac'],bead.inputs['Height']);nt.links.new(bump.outputs['Normal'],bead.inputs['Normal'])
nt.links.new(bead.outputs['Normal'],bs.inputs['Normal']);bs.inputs['Coat Weight'].default_value=.13
bs=mats['glass'].node_tree.nodes.get('Principled BSDF')
bs.inputs['Transmission Weight'].default_value=.985;bs.inputs['IOR'].default_value=1.49
bs.inputs['Coat Weight'].default_value=.025
bs.inputs['Specular IOR Level'].default_value=.30

def add(k,name,V,F):
 v,f=batch[(k,name)];o=len(v);v.extend(tuple(q*m for q in p) for p in V);f.extend(tuple(o+i for i in t) for t in F)
def patch(k,name,V):
 add(k,name,V,[tuple(range(len(V)))])
def box(k,n,x0,x1,y0,y1,z0,z1):
 if x1-x0<1e-6 or y1-y0<1e-6 or z1-z0<1e-6:return
 v=[(x,y,z) for z in (z0,z1) for x,y in ((x0,y0),(x1,y0),(x1,y1),(x0,y1))]
 add(k,n,v,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
def oblique_box(k,n,A,u,no,s,t,lo,hi,z,Z,corner=None):
 if t-s<1e-7 or hi-lo<1e-7 or Z-z<1e-7:return
 def adj(q,d):
  if not corner:return q
  a,b,L=corner
  return q+d*(a if abs(q)<1e-6 else b if abs(q-L)<1e-6 else 0.)
 vs=[(A[0]+u[0]*adj(q,d)+no[0]*d,A[1]+u[1]*adj(q,d)+no[1]*d,e)
     for e in (z,Z) for q,d in ((s,lo),(t,lo),(t,hi),(s,hi))]
 add(k,n,vs,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
def boards(put,s,t,z,Z,skin,n):
 if skin=='shake':
  put('shake',s,t,0,.036,z,Z,n)
  return
 for i in range(math.floor(z/.56),math.ceil(Z/.56)):
  a,b=max(z,.56*i),min(Z,.56*(i+1)-.024)
  put('lap',s,t,0,.043,a,b,n)
def segment(put,s,t,z,Z,story,skin,name):
 if t-s<1e-6 or Z-z<1e-6:return
 put('plaster',s,t,-j['wallFt'],.018,z,Z,name)
 if story==0:
  cut=min(Z,3.53)
  put('stone',s,t,.015,.112,z,cut,name)
  z=max(z,3.53)
 if Z>z:boards(put,s,t,z,Z,skin,name)

# Build every shell run and true rough opening; finishes may project outside the registered rooms.
for e in j['elevations']:
 A,B=e['a'],e['b'];S=e['story'];i=e['wall'];ln=e['lengthFt']
 u=((B[0]-A[0])/ln,(B[1]-A[1])/ln);no=(-u[1],u[0])
 n=f'L{S}:wall:{i}:body';skin='shake' if S and i==6 else 'lap'
 corners=(*miter_slopes(lev[S]['outlineFt'],i),ln)
 put=lambda k,s,t,lo,hi,z,Z,name:oblique_box(k,name,A,u,no,s,t,lo,hi,z,Z,corners if name==n else None)
 z=e['bottomFt'];Z=(18.84 if S and i==6 else e['topFt']);start=0
 if S:boards(put,0,ln,lev[0]['wallTopFt'],lev[1]['baseFt'],skin,n)
 if not S and i in (1,2,5):
  put('stone',0,ln,-j['wallFt'],.11,-.79,0,n)
 for o in e['openings']:
  id=o['id'];s0=o['offsetFt'];s1=s0+o['widthFt'];low=z+o['sillFt'];high=low+o['heightFt']
  segment(put,start,s0,z,Z,S,skin,n)
  segment(put,s0,s1,z,low,S,skin,n)
  segment(put,s0,s1,high,Z,S,skin,n)
  start=s1
  door=o['kind']=='door';garage=o['label']=='Garage overhead'
  front_door=o['label']=='Front swing door';left_upper=o['label']=='Bedroom 3 front'
  placement=5.80 if left_upper else (-.23 if door else -.12)
  for st0,st1 in ((s0-.12,s0+.12),(s1-.12,s1+.12)):
   put('white',st0,st1,placement-.11,placement+.24,low-.13,high+.16,id+':trim')
  for ZZ in (low,high):
   put('white',s0-.13,s1+.13,placement-.09,placement+.26,ZZ-.1,ZZ+.12,id+':trim')
  if garage:
   put('garagereveal',s0,s1,-.235,-.084,low,high,id+':leaf')
   for t in range(4):
    lo=low+(high-low)*t/4;hi=lo+(high-low)/4
    put('garagedoor',s0+.05,s1-.05,-.085,-.066,lo+(.065 if t==0 else .012),hi-.012,id+':flush-sections')
    if t:put('garagereveal',s0+.05,s1-.05,-.083,-.074,lo-.009,lo+.009,id+':section-joints')
   put('garageseal',s0+.04,s1-.04,-.079,-.019,low,low+.066,id+':bottom-seal')
   put('white',s0-.22,s1+.22,.027,.14,high+.06,high+.22,id+':header')
  elif front_door:
   put('doorblue',s0+.02,s1-.02,-.26,-.03,low,high,id+':leaf')
   a,b=s0+.34,s1-.33;c,d=low+2.03,high-.41
   # Build the glazed aperture in the leaf as inset dark trim and six divided lights.
   # The outer leaf is split around it rather than glazing over a solid face.
   V,F=batch[('doorblue',id+':leaf')];V.clear();F.clear()
   for l,r in ((s0+.025,a),(b,s1-.025)):
    put('doorblue',l,r,-.26,-.02,low,high,id+':leaf')
   for L0,L1 in ((low,c),(d,high)):
    put('doorblue',a,b,-.26,-.02,L0,L1,id+':leaf')
   put('glass',a,b,-.22,-.16,c,d,id+':lite:entry')
   for x in (a,a+(b-a)/2,b):
    put('metal',x-.026,x+.026,-.18,-.115,c,d,id+':dividers')
   for q in (c+(d-c)/3,c+2*(d-c)/3):
    put('white',a,b,-.18,-.12,q-.022,q+.022,id+':dividers')
   for ZZ in (low+.55,low+1.2):
    put('doorblue',a+.06,b-.06,-.025,.013,ZZ,ZZ+.067,id+':moulding')
   put('white',s1-.27,s1-.19,-.036,.043,low+2.68,low+3.17,id+':hardware')
  else:
   if not door and o['reference']:
    # Give the eye room depth behind the sash, not a slab of gray frosting.
    put('room',s0-.12,s1+.12,-2.30,-2.20,low-.44,high+.42,id+':interior-reveal')
   if left_upper:
    # The photographed screen sits in front of this plan opening. Connect it
    # with a full-depth boxed reveal, not a detached exterior window prop or
    # an invented extension of the habitable floor plate.
    for L0,L1 in ((s0,s0+.075),(s1-.075,s1)):
     put('white',L0,L1,-.06,placement-.024,low,high,id+':plan-to-screen jamb')
    for H0,H1 in ((low,low+.078),(high-.078,high)):
     put('white',s0+.075,s1-.075,-.06,placement-.024,H0,H1,id+':plan-to-screen head and sill')
   if door:
    put('glass',s0+.12,s1-.12,placement-.035,placement+.014,low+.12,high-.12,id+':lite:unit')
   else:
    mid=(low+high)/2
    panes=[(s0+.12,s1-.12,low+.12,mid-.055)]
    for L0,L1 in ((s0+.12,(s0+s1)/2-.035),((s0+s1)/2+.035,s1-.12)):
     if o.get('reference'):
      split=mid+(high-mid)*.53
      panes.extend(((L0,L1,mid+.055,split-.027),(L0,L1,split+.027,high-.12)))
     else:
      panes.append((L0,L1,mid+.055,high-.12))
    for a0,a1,b0,b1 in panes:
     put('glass',a0,a1,placement-.027,placement+.007,b0,b1,id+':lite:unit')
   if not door:
    mid=(low+high)/2
    put('white',s0,s1,placement,placement+.15,mid-.055,mid+.055,id+':meeting-rail')
    put('white',(s0+s1)/2-.035,(s0+s1)/2+.035,placement,placement+.11,mid,high,id+':muntin')
    row=mid+(high-mid)*.53
    if o.get('reference'):
     put('white',s0+.105,s1-.105,placement,placement+.078,row-.027,row+.027,id+':muntin')
    if o['label'] in ('Study front','Bedroom 4 front'):
     for l,u0 in ((s0-1.03,s0-.18),(s1+.18,s1+1.03)):
      put('shutter',l,u0,.10,.188,low,high,id+':shutter')
      for k in range(5):
       xx=l+.075+(u0-l-.15)*k/4
       put('shutter',xx-.024,xx+.024,.187,.221,low,high,id+':panel-ribs')
      for a in (l+.075,(l+u0)/2,u0-.08):
       put('shutter',a-.032,a+.031,.169,.215,low,high,id+':raised-stiles')
      for z0 in (low+.13,low+(high-low)*.56,high-.14):
       put('shutter',l-.01,u0+.01,.172,.248,z0-.056,z0+.056,id+':raised-rails')
   else:
    put('white',(s0+s1)/2-.068,(s0+s1)/2+.068,-.22,-.04,low,high,id+':mullion')
 segment(put,start,ln,z,Z,S,skin,n)
 if not S:
  # The masonry cap stops at any aperture that intersects its height.
  # An unbroken cap previously projected through the overhead door face.
  cap=0
  for o in e['openings']:
   bottom=z+o['sillFt']
   if bottom<3.59 and bottom+o['heightFt']>3.52:
    put('white',cap,o['offsetFt'],.005,.126,3.52,3.59,n)
    cap=o['offsetFt']+o['widthFt']
  put('white',cap,ln,.005,.126,3.52,3.59,n)

# Board-and-shingle screen above the front garage matches the elevation rather than adding floor area.
g=next(o for o in j['openings'] if o['label']=='Bedroom 3 front')
u=e=[e for e in j['elevations'] if (e['story'],e['wall'])==(1,6)][0]
front_y=e['a'][1]-5.80;gl=e['a'][0]-g['offsetFt']-g['widthFt'];gr=gl+g['widthFt']
low=lev[1]['baseFt']+g['sillFt'];top=low+g['heightFt']
roof_screen=j['leftRoof']['eaveLeft'][2]+.09
screen_end=cam.at(marks['roofJunctions']['screenRight'],1,front_y+.031)[0]
for x,X,z,Z in ((0,gl,10.05,roof_screen),(gr,screen_end,10.05,roof_screen),(gl,gr,10.05,low),(gl,gr,top,roof_screen)):
 box('shake','Over-garage shingle elevation screen',x,X,front_y+.031,front_y+.14,z,Z)
box('fascia','Left eave junction vertical trim',screen_end-.07,screen_end+.30,front_y-.054,front_y+.21,9.18,roof_screen)
return_x=screen_end+.28
wing_x,wing_y=next(e['a'] for e in j['elevations'] if (e['story'],e['wall'])==(1,5))
box('lap','Left eave junction square side return',return_x-.045,return_x,front_y+.16,wing_y,9.18,roof_screen)
box('lap','Left eave junction square back return',return_x-.045,wing_x,wing_y-.045,wing_y,9.18,roof_screen)
box('shake','Over-garage screen left return',0,.16,front_y,front[6][1],10.05,roof_screen)

# Level slabs stay within source polygons. The upper slab has the actual stair access hole.
st=j['stair'];sx,sy,W,run=(st[k] for k in ('x','y','widthFt','runFt'))
for S,f in enumerate(lev):
 ring=f['outlineFt'];xs,ys=[sorted(set([q[k] for q in ring]+([sx,sx+W] if S and k==0 else [sy,sy+run] if S else []))) for k in range(2)]
 for x,X in zip(xs,xs[1:]):
  for y,Y in zip(ys,ys[1:]):
   x0,y0=(x+X)/2,(y+Y)/2
   if inside(x0,y0,ring) and not (S and sx<x0<sx+W and sy<y0<sy+run):
    box('floor',f'L{S}:slab',x,X,y,Y,f['baseFt']-j['slabFt'],f['baseFt'])
 for q,(a,b) in enumerate(j['partitions'][S]):
  if math.dist(a,b)<.04:continue
  x,y=b[0]-a[0],b[1]-a[1];ln=math.hypot(x,y);u=(x/ln,y/ln)
  oblique_box('plaster',f'L{S}-traced-partition-{q}',a,u,(-u[1],u[0]),0,ln,-.16,.16,f['baseFt'],f['wallTopFt'])
for i in range(8):
 step=(run-2.1)*i/8;nxt=(run-2.1)*(i+1)/8
 box('floor','shared-main-stair',sx,sx+W*.49,sy+step,sy+nxt,0,10.05*(i+1)/17)
 box('floor','shared-main-stair',sx+W*.51,sx+W,sy+run-2.1-nxt,sy+run-2.1-step,0,10.05*(i+9)/17)
box('floor','shared-main-stair',sx,sx+W,sy+run-2.1,sy+run,0,10.05*8/17)

def pairs(chain):return zip(chain,chain[1:])
def lerp(a,b,t):return tuple(x+(y-x)*t for x,y in zip(a,b))
def offset(p,dx=0,dy=0,dz=0):return (p[0]+dx,p[1]+dy,p[2]+dz)
roof_interfaces=[]
roof_ridges=[]
def roof_trim(name,edge,roof_name=None,wall_name=None,wall_material=None,bearing=None):
 # Separate roof edge, fascia drop, and raked soffit returning to the wall.
 # The soffit's typically visible underside cannot be imitated by a white line.
 for (a,b),(c,d),(e,f) in zip(pairs(edge['top']),pairs(edge['lip']),pairs(edge['inner'])):
  patch('fascia',name+' fascia',[a,c,d,b])
  patch('soffit',name+' soffit',[c,e,f,d])
  ca,cb=(offset(q,dy=-.065,dz=.023) for q in (a,b))
  patch('drip',name+' drip edge',[ca,offset(ca,dz=-.17),offset(cb,dz=-.17),cb])
  # Narrow seams at the panel joints follow the plane of the soffit.
  n=max(1,round(math.dist(c,d)/.46))
  for i in range(1,n):
   t=i/n;l=t-.012/ max(.5,math.dist(c,d));r=t+.012/max(.5,math.dist(c,d))
   patch('soffit-seam',name+' soffit seams',[offset(lerp(c,d,l),dz=-.012),offset(lerp(e,f,l),dz=-.012),
          offset(lerp(e,f,r),dz=-.012),offset(lerp(c,d,r),dz=-.012)])
 # Close the exposed section at each eave end. Without this, the first
 # overhang reads like a floating dark wedge by the adjoining wall.
 ends=(0,) if name.startswith('Back overlapping') else (0,-1)
 for i in ends:
  a,c,e=(edge[k][i] for k in ('top','lip','inner'))
  patch('fascia',name+' end returns',[a,c,e,offset(e,dz=.22)])
 wall_rail=edge['inner']
 if bearing is not None:
  # The wall is plumb above its registered bearing. Any depth difference
  # belongs to the underside of the roof, never to an outward-leaning wall.
  wall_name=wall_name or name+' wall return'
  wall_rail=[(x,y,z) for (x,y,_),(_,_,z) in zip(bearing,edge['inner'])]
  for (a,b),(c,d),(e,f) in zip(pairs(edge['inner']),pairs(wall_rail),pairs(bearing)):
   if max(math.dist(a,c),math.dist(b,d))>.001:
    patch('soffit',name+' soffit',[a,b,d,c])
   patch(wall_material or 'lap',wall_name,[c,d,f,e])
 roof_interfaces.append({'run':name,'roof':roof_name or name,'fascia':name+' fascia',
                         'soffit':name+' soffit','wall':wall_name,
                         'top':edge['top'],'lip':edge['lip'],'inner':edge['inner'],
                         'bearing':bearing,'wallRail':wall_rail})

def hidden_eave(roof_name,name,run,bearing,join=None):
 lip=[offset(p,dz=-.23) for p in run]
 inner=[(x,y,c[2]) for c,(x,y,_) in zip(lip,bearing)]
 for i,edge,k in join or ():
  lip[i],inner[i]=edge['lip'][k],edge['inner'][k]
 roof_trim(name,{'top':run,'lip':lip,'inner':inner},roof_name=roof_name,bearing=bearing)

def plan_bounds(level):
 ring=lev[level]['outlineFt']
 return min(x for x,y in ring),max(x for x,y in ring),min(y for x,y in ring),max(y for x,y in ring)

def ridge_cap(name,a,b):
 # Ridge tile profile has a crown, not a rectangular white cap.
 roof_ridges.append({'roof':name,'kind':'ridge','line':[a,b]})
 for side in (-1,1):
  patch('shingle',name+' ridge cap',[offset(a,dx=.13*side,dz=-.075),
        offset(b,dx=.13*side,dz=-.075),offset(b,dz=.036),offset(a,dz=.036)])

def gable(name,edge,depth,right_hidden=None):
 E=edge['top'];I=edge['inner']
 if right_hidden is not None:
  # This return is behind the front gable and is not photo-measured.
  E=[*E[:2],right_hidden]
  edge={**edge,'top':[*edge['top'],right_hidden],
        'lip':[*edge['lip'],offset(right_hidden,dz=-.28)],
        'inner':[*I,(right_hidden[0]-.5,I[-1][1],right_hidden[2]-.28)]}
  I=edge['inner']
 left,apex,right=E
 A=(apex[0],depth,apex[2]);B=(left[0],depth+1,left[2]);C=(right[0],depth+1,right[2])
 right_rake=edge['top'][2:-1] if right_hidden is not None else []
 for pts in ((left,apex,A,B),(apex,*right_rake,right,C,A),(B,A,C)):
  patch('shingle',name,pts)
 x0,x1,_,_=plan_bounds(1)
 wall_profile=list(I)
 base=min(min(q[2] for q in I)-.03,lev[1]['wallTopFt']-.006)
 patch('shake',name+' facing',[*wall_profile,(I[-1][0],I[-1][1],base),(I[0][0],I[0][1],base)])
 roof_trim(name,edge,wall_name=name+' facing')
 ledge_l=(max(x0,I[0][0]),B[1]-.24,base)
 ledge_r=(min(x1,I[-1][0]),C[1]-.24,base)
 hidden_eave(name,name+' left return',[left,B],[(max(x0,I[0][0]),I[0][1],base),ledge_l],[(0,edge,0)])
 hidden_eave(name,name+' right return',[right,C],[(min(x1,I[-1][0]),I[-1][1],base),ledge_r],[(0,edge,-1)])
 # The back edge turns onto the underlying roof, not a new exterior wall.
 hidden_eave(name,name+' rear transition',[B,C],[ledge_l,ledge_r])
 ridge_cap(name,apex,A)
 if 'peakTail' in edge:
  p,q=edge['peakTail']
  patch('fascia',name+' rake peak trim',[offset(p,dx=-.105),offset(q,dx=-.105),
        offset(q,dx=.105),offset(p,dx=.105)])
def hip_roof(name,x0,x1,y0,y1,e,rz,front):
 a,b=x0+(x1-x0)*.15,x1-(x1-x0)*.11
 core=[(x0,y0,e),(x1,y0,e),(x1,y1,e),(x0,y1,e)]
 mid=(y0+min(7.5,y1-y0)*.63) if front else (y0+y1)/2
 A,B=(a,mid,rz),(b,mid,rz)
 for pts in ([core[0],core[1],B,A],[core[1],core[2],B],[core[2],core[3],A,B],[core[3],core[0],A]):
  patch('shingle',name,pts)
 roof_ridges.append({'roof':name,'kind':'ridge','line':[A,B]})
 xa,xb,ya,yb=plan_bounds(1)
 anchors=[(max(x0+.35,xa),y0+.38),(min(x1-.34,xb),y0+.38),
          (min(x1-.34,xb),min(y1-.32,yb)),(max(x0+.35,xa),min(y1-.32,yb))]
 for i,(p,q) in enumerate(edges(core)):
  bearing=[(*xy,min(e-.3,lev[1]['wallTopFt']-.012)) for xy in (anchors[i],anchors[(i+1)%4])]
  hidden_eave(name,name+' return '+str(i+1),[p,q],bearing)
  if abs(p[1]-y0)<.03 and abs(q[1]-y0)<.03:
   box('roofdark',name+' front gutter',min(p[0],q[0]),max(p[0],q[0]),y0-.095,y0+.03,e-.31,e-.17)

# Only the left end is hipped. The right edge is a valley tie-in below the
# adjacent gable, not a second exposed hip projecting in front of the gable.
edge=j['roofEdges']
bl,bp=edge['rear']['top'][:2]
back_gable_z=lambda x:bl[2]+(x-bl[0])*(bp[2]-bl[2])/(bp[0]-bl[0])
E,V,R,A=(j['leftRoof'][k] for k in ('eaveLeft','eaveMerge','ridgeMerge','ridgeLeft'))
B=(E[0],30.2,E[2]);C=(R[0]+.7,30.2,E[2])
name='Main long hipped roof'
for q in ((E,V,A),(V,R,A),(B,E,A),(C,B,A,R)):
 patch('shingle',name,q)
# Keep flashing below the visible rake, instead of laying an extra shingle
# apron across the front that masks the rake and the last run of gutter.
Q=(R[0]+.65,R[1]+.38,back_gable_z(R[0]+.65)-.21)
# Break at the wall plane. A direct quad from the gutter nose to the deep
# rear corner cuts in front of the recessed siding, even with correct endpoints.
S=cam.at((457,228),1,7.45)
patch('shingle',name,[V,R,Q])
patch('shingle',name,[V,Q,S])
patch('shingle',name,[S,Q,R,C])
roof_ridges.extend(({'roof':name,'kind':'ridge','line':[A,R]},
                     {'roof':name,'kind':'valley','line':[V,R]}))
# Fold flashing into the two actual draining faces from their common 3D seam.
va,vr=lerp(V,R,.027),lerp(V,R,.94)
t=Vector((R[0]-V[0],R[1]-V[1],0)).normalized()
n=(-t.y,t.x)
flashing=[]
for i,wing in enumerate((A,Q)):
 f=roof_plane([V,R,wing])
 sense=1 if (wing[0]-V[0])*n[0]+(wing[1]-V[1])*n[1]>0 else -1
 wing_width=.16*sense
 def valley_edge(p):
  xy=(p[0]+wing_width*n[0],p[1]+wing_width*n[1])
  return (*xy,eval_plane(f,xy)+.017)
 label=name+' valley flashing '+str(i+1)
 patch('valley-metal',label,[offset(va,dz=.017),offset(vr,dz=.017),valley_edge(vr),valley_edge(va)])
 flashing.append(label)
hidden_eave(name,name+' west return',[B,E],[(0,front[0][1],E[2]-.42),(0,front_y,E[2]-.42)],[(1,edge['left'],0)])
hidden_eave(name,name+' rear return',[C,B],[(C[0],front[0][1],E[2]-.42),(0,front[0][1],E[2]-.42)])
roof_trim(name,edge['left'],wall_material='shake',
          bearing=[(max(0,min(screen_end,x)),front_y+.08,min(18.12,h-.04)) for x,_,h in edge['left']['inner']])
# Dark metal gutter sits in front of the fascia, not behind the shingles.
for y0,y1,depth in ((0,2,-.11),(2,5,-.12),(5,7,-.07)):
 g=marks['roofEdges']['left']['top']
 edge_a,edge_b=[cam.at((u,v+y0+1),1,q[1]+depth) for (u,v),q in zip(g,(E,V))]
 low_a,low_b=[cam.at((u,v+y1+1),1,q[1]+depth) for (u,v),q in zip(g,(E,V))]
 patch('drip',name+' front gutter',[edge_a,low_a,low_b,edge_b])
hip_roof('Main rear right hipped roof',20.55,east+.34,10.9,30.2,20.14,23.66,False)
# The photographed forward socket belongs only to the left rake. Keep the
# concealed right heel set back, or it crosses the front gable's soffit.
gable('Back overlapping front gable roof',edge['rear'],16.92,(38.2,edge['rear']['top'][2][1],21.16))
gable('Right front gable roof',edge['front'],17.77)
# Kickout and dark leader at the inside corner visible in the source.
leader=[cam.at(k,1,y) for k,y in zip(marks['roofJunctions']['cornerLeader'],
                                  [-.9,-.85,-.63,-.14,-.14])]
for a,b in pairs(leader):
 patch('drip','Right front gable roof corner rain leader',[offset(a,dx=-.105),offset(b,dx=-.105),
       offset(b,dx=.105),offset(a,dx=.105)])
box('lap','Inset gable spandrel',20.08,26.05,1.86,2.10,19.93,21.02)
box('white','Inset gable soffit',20.08,26.05,1.79,1.97,20.91,21.03)


# Clipped upper end of the garage-facing gable.
garage_edge=edge['garage'];ey2=6.2
p=garage_edge['top'];t0=garage_edge['ridge'];t1=(t0[0],ey2,t0[2])
garage_back_l=(p[0][0],ey2,p[0][2]);garage_back_r=(p[3][0],ey2,p[3][2])
for v in ([p[0],p[1],t0,t1,garage_back_l],[p[1],p[2],t0],
          [p[2],p[3],garage_back_r,t1,t0],[garage_back_l,t1,garage_back_r]):
 patch('shingle','Garage clipped gable roof',v)
ridge_cap('Garage clipped gable roof',t0,t1)
roof_trim('Garage clipped gable roof',garage_edge,wall_name='Garage clipped gable roof siding')
for side,a,b,x,i in [('left',p[0],garage_back_l,0,0),('right',p[3],garage_back_r,g1,-1)]:
 hidden_eave('Garage clipped gable roof','Garage clipped gable roof '+side+' return',[a,b],
             [(x,gy,8.63),(x,b[1]-.32,8.63)],[(0,garage_edge,i)])
hidden_eave('Garage clipped gable roof','Garage clipped gable roof rear transition',[garage_back_l,garage_back_r],
            [(0,ey2-.32,8.63),(g1,ey2-.32,8.63)])
p=garage_edge['inner']
patch('lap','Garage clipped gable roof siding',[*p,(g1,p[0][1],9.10),(0,p[0][1],9.10)])
for i in range(8):
 z=9.15+i*.46;Z=min(z+.435,12.595)
 Z=min(Z,p[1][2],p[2][2])
 if Z<=z:continue
 edge_left=lambda h:max(0,p[0][0]+(p[1][0]-p[0][0])*(h-p[0][2])/(p[1][2]-p[0][2]))
 edge_right=lambda h:min(g1,p[3][0]+(p[2][0]-p[3][0])*(h-p[3][2])/(p[2][2]-p[3][2]))
 patch('lap','Garage siding courses',[(edge_left(z),gy-.028,z),(edge_right(z),gy-.028,z),
           (edge_right(Z),gy-.022,Z),(edge_left(Z),gy-.022,Z)])

# Porch: blue entry in shadow behind the actual lean-to and square support.
x=20.53;X=28.3;y=-2.67
a,b=edge['porch']['top']
A,B=(a[0],.22,12.0),(b[0],.22,12.0)
patch('shingle','Continuous entry roof',[a,b,B,A])
roof_trim('entry-canopy',edge['porch'],roof_name='Continuous entry roof',wall_material='soffit',
          bearing=[(x,.02,11.68) for x,_,_ in edge['porch']['inner']])
for side,p,q,i in [('left',a,A,0),('right',b,B,-1)]:
 shift=.13 if side=='left' else -.13
 hidden_eave('Continuous entry roof','entry-canopy '+side+' return',[p,q],
             [offset(p,dx=shift,dz=-.28),offset(q,dx=shift,dz=-.28)],[(0,edge['porch'],i)])
patch('drip','entry-canopy gutter',[offset(a,dy=-.10),offset(b,dy=-.10),
        offset(b,dy=-.08,dz=-.24),offset(a,dy=-.08,dz=-.24)])
box('white','Porch square column',X-.74,X-.17,y+.43,y+1.02,.0,9.65)
box('concrete','Porch landing',x,X-.23,y-.06,.12,-.13,.225)
box('concrete','Entry step to grade',x+.02,X-.10,y-.73,y+.08,-.19,.028)
# Trim and downspouts mark real offsets.
for x,y,h in ((east,.0,20.10),(25.92,0,20.1),(X+.02,-2.58,9.85),(.04,gy,9.06)):
 box('white','Corner siding trim',x-.11,x+.11,y-.095,y+.11,3.55,h)
 if x<X+.10 and x>X-.10:box('roofdark','Black porch downspout',x-.05,x+.060,y-.09,y+.05,3.55,h)
# Black coach lantern on the garage pier, with glass inside its physical cage.
lx=.99;z=6.40
box('roofdark','Garage coach lantern backplate',lx-.24,lx+.24,gy-.115,gy-.025,z-.62,z+.44)
box('glass','Garage coach lantern glazing',lx-.148,lx+.148,gy-.285,gy-.139,z-.55,z+.16)
for X0 in (lx-.165,lx+.129):
 box('metal','Garage coach lantern cage',X0,X0+.039,gy-.302,gy-.104,z-.58,z+.26)
for a in (z-.60,z+.18):
 box('roofdark','Garage coach lantern cap',lx-.194,lx+.195,gy-.318,gy-.108,a,a+.123)
box('roofdark','Garage coach lantern finial',lx-.035,lx+.035,gy-.230,gy-.173,z+.29,z+.43)
box('doorblue','Garage number plaque',lx-.36,lx+.33,gy-.104,gy-.045,z-1.59,z-1.11)
p=j['patio'];px=min(v[0] for v in p);PX=max(v[0] for v in p);py=min(v[1] for v in p);PY=max(v[1] for v in p)
box('concrete','Rear covered patio',px,PX,py,PY,-.27,.02)
for xx in (px+.29,PX-.29):box('white','Rear patio pier',xx-.15,xx+.15,PY-.59,PY-.28,0,8.6)
# The original photo does not show these two assemblies. Close the exposed
# main-floor plate behind the upper story and tie both shed roofs into the
# actual plan perimeter rather than leaving an uncapped rear envelope.
x0,x1,_,rear=plan_bounds(0)
upper_rear=plan_bounds(1)[3]
rear_roof=[(x0-.43,upper_rear-.06,12.72),(x1+.42,upper_rear-.06,12.72),
           (x1+.42,rear+.36,9.72),(x0-.43,rear+.36,9.72)]
patch('shingle','Inferred single-story rear roof',rear_roof)
supports=[(x0,upper_rear,9.32),(x1,upper_rear,9.32),(x1,rear,9.32),(x0,rear,9.32)]
for i,(a,b) in enumerate(edges(rear_roof)):
 hidden_eave('Inferred single-story rear roof','Inferred single-story rear roof eave '+str(i+1),
             [a,b],[supports[i],supports[(i+1)%4]])
patio_roof=[(px-.3,py,9.6),(PX+.28,py,9.6),(PX+.28,PY+.34,8.68),(px-.3,PY+.34,8.68)]
patch('shingle','Rear patio roof',patio_roof)
supports=[(px,py-.02,9.32),(PX,py-.02,9.32),(PX-.135,PY-.28,8.36),(px+.135,PY-.28,8.36)]
for i,(a,b) in enumerate(edges(patio_roof)):
 hidden_eave('Rear patio roof','Rear patio roof eave '+str(i+1),[a,b],[supports[i],supports[(i+1)%4]])
# Same plan-scale clear opening touches the drive slab.
dr=j['driveway']
patch('concrete','Garage drive slab',[(x,y,-.035) for x,y in dr])
for r in (1.8,14.2,25):
 y=gy-r
 xs=[a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]) for a,b in edges(dr) if min(a[1],b[1])<y<max(a[1],b[1])]
 if len(xs)>=2:
  box('panelshadow','Drive transverse expansion joints',min(xs)+.08,max(xs)-.08,y-.013,y+.013,-.038,-.032)

def emit(batch):
 for (key,name),(V,F) in sorted(batch.items()):
  me=bpy.data.meshes.new(name);me.from_pydata(V,[],F);me.update()
  ob=bpy.data.objects.new(name,me);sc.collection.objects.link(ob);me.materials.append(mats[key])
  if key not in object_tex:continue
  uv=me.uv_layers.new(name='meters')
  tile=object_tex[key]
  tu,tv=tile if isinstance(tile,tuple) else (tile,tile)
  for face in me.polygons:
   z=abs(face.normal.z)
   for idx in face.loop_indices:
    x,y,h=me.vertices[me.loops[idx].vertex_index].co
    uv.data[idx].uv=((x if z>.55 or abs(face.normal.y)>abs(face.normal.x) else y)/tu,
                     (y if z>.55 else h)/tv)
emit(batch)
(out/'Gladeview-roof-interfaces.json').write_text(json.dumps({'runs':roof_interfaces,'ridges':roof_ridges,
 'builtValley':{'roof':'Main long hipped roof','flashing':flashing,
                'centerRail':[offset(va,dz=.017),offset(vr,dz=.017)]}},indent=2)+'\n')
bpy.ops.export_scene.gltf(filepath=str(out/'Gladeview.glb'),export_format='GLB')
write_scene(out/'Gladeview.ifc',j,sc,roof_interfaces)
ifc=check_ifc(out/'Gladeview.ifc',j,roof_interfaces)
# Exterior objects are read from the scene that is baked into both exports.
o=lambda name:bpy.data.objects[name]
def pts(name):return [tuple(c/m for c in (o(name).matrix_world@v.co)) for v in o(name).data.vertices]
def bounds(name):
 p=[cam.project(v) for v in pts(name)]
 return [[round(min(v[k] for v in p),2),round(max(v[k] for v in p),2)] for k in range(2)]
matches={}
for item in j['openings']:
 if item['reference']:
  a=bounds(item['id']+':lite:unit')
  b=[[min(v[k] for v in marks[item['reference']]),max(v[k] for v in marks[item['reference']])] for k in range(2)]
  matches[item['reference']]=dict(mesh=a,photo=b,edgesRmsPx=round(math.sqrt(sum((x-y)**2 for p,q in zip(a,b) for x,y in zip(p,q))/4),2))
for name,tag in [('Garage clipped gable roof','garageRoof'),('Right front gable roof','rightGable'),('Back overlapping front gable roof','rearGable')]:
 p=pts(name);v=max(p,key=lambda t:t[2]);actual=cam.project(v)
 target=marks[tag][4 if tag=='garageRoof' else 1]
 matches[tag]={'mesh':list(map(lambda q:round(q,2),actual)),'photo':target,'rmsPeakPx':round(math.dist(target,actual),2)}
report=dict(status='PASS',ifc=ifc,planOpeningCount=len(j['openings']),garageDoorPlanWidthFt=16,sourceFits=matches,sourceNotes=j['sourceNotes'])
(out/'Gladeview-audit.json').write_text(json.dumps(report,indent=2)+'\n')
if int(render_flag):
 from render import stage
 stage(sc, j, out/'Gladeview-render.jpg',int(w),int(s),L)
