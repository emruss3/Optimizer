"""Register the pinned Warwick archive to the planner without editing its model or sheets."""
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

FEET=.3048
SITE_NODES=('entry-court-walk','garage-court-pavers','garage-court-paver-edge')


def inside(x, y, ring):
    return sum((a[1]>y)!=(b[1]>y) and x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]
               for a,b in zip(ring,ring[1:]+ring[:1]))%2==1


def rects(ring):
    xs,ys=[sorted({p[i] for p in ring}) for i in (0,1)]
    boxes=[]
    for y,Y in zip(ys,ys[1:]):
        for x,X in zip(xs,xs[1:]):
            if not inside((x+X)/2,(y+Y)/2,ring):
                continue
            if boxes and boxes[-1][2]==x and boxes[-1][1]==y and boxes[-1][3]==Y:
                boxes[-1][2]=X
            else:
                boxes.append([x,y,X,Y])
    return boxes


def compile_registration(root):
    receipt=json.loads((root/'review.json').read_text())
    a=receipt['artifacts']
    def verified(role):
        data=(root/a[role]['file']).read_bytes()
        if hashlib.sha256(data).hexdigest()!=a[role]['sha256']:
            raise ValueError('Changed source archive '+role)
        return data
    g=json.loads(verified('geometry'));buf=verified('model')
    for k in ('mainPlan','upperPlan','bim','facade','audit'):
        verified(k)
    js=json.loads(buf[20:20+struct.unpack_from('<I',buf,12)[0]])
    x_front=max(x for x,y in g['levels'][0]['outlineFt'])
    y_left=min(y for x,y in g['levels'][0]['outlineFt'])
    def pt(x,y):return [y-y_left,x_front-x]
    def box(a,b,c,d):
        A,B=pt(a,b),pt(c,d)
        return [min(A[0],B[0]),min(A[1],B[1]),max(A[0],B[0]),max(A[1],B[1])]
    pts=[];removed=[]
    for n in js['nodes']:
        if n.get('name') in SITE_NODES:
            removed.append(n['name'])
            continue
        if 'mesh' not in n:continue
        if {'matrix','translation','rotation','scale','children'} & n.keys():
            raise ValueError('Warwick coordinate proof expects world-baked positions')
        for p in js['meshes'][n['mesh']]['primitives']:
            q=js['accessors'][p['attributes']['POSITION']]
            for x,y,z in (q['min'],q['max']):
                pts.append([*pt(x/FEET,-z/FEET),y/FEET])
    assert sorted(removed)==sorted(SITE_NODES)
    L,F=(math.floor(min(p[i] for p in pts)*100)/100 for i in (0,1))
    R,B,H=(math.ceil(max(p[i] for p in pts)*100)/100 for i in (0,1,2))

    def aperture(w,o):
        a,b=w['a'],w['b']
        s,t=o['offsetFt'],o['offsetFt']+o['widthFt']
        L=w['lengthFt']
        return [pt(*(a[i]+u*(b[i]-a[i])/L for i in (0,1))) for u in (s,t)]
    door=None;garage=None;floors=[]
    for story,lev in enumerate(g['levels']):
        openings=[]
        for w in g['elevations']:
            if w['story']!=story:continue
            for o in w['openings']:
                p,q=aperture(w,o)
                axis=0 if abs(p[1]-q[1])<1e-5 else 1
                kind='garage' if o['id']=='M-6-1141' else 'entry' if o['kind']=='door' else 'window'
                run=sorted([p[axis],q[axis]])
                openings.append(dict(kind=kind,x1=run[0],x2=run[1],y=p[1-axis],**({'axis':'y'} if axis else {})))
                if o['id']==g['portico']['entryOpening']:door=list((x+y)/2 for x,y in zip(p,q))
                if kind=='garage':garage=dict(at=list((x+y)/2 for x,y in zip(p,q)),width=o['widthFt'],face='left')
        ring=[pt(*p) for p in lev['outlineFt']]
        floors.append(dict(label='Upper level' if story else 'Main level',shell=rects(ring),rooms=[],links=[],
                           openings=openings,
                           **({'porch':rects([pt(*p) for p in g['porch']])} if not story else {})))
    assert garage and door
    # Inside face of the drawn utility stair / garage separator, desk-scaled
    # from the original main sheet. The garage-side access stair belongs to the
    # garage, not the mudroom. The floor-plate clipping excludes exterior recesses.
    stair_return=next((aa,bb) for aa,bb in g['partitions'][0]
                      if abs(aa[0]-bb[0])<1e-8 and abs(aa[0]-56.74809160305344)<.0001)
    divider=stair_return[0][0]
    stair_y=stair_return[0][1]
    main_sha=g['sourceManifest'][0]['sha256']
    assert main_sha=='b560f823a25b8340902f58e314c6b11d08a42d57da7f64f61e111e1b730b6d9a'
    # Original 1536px sheet: the mudroom/garage stair interface is x956.
    stair_x=(956-242)*(18/262)
    floors[0]['garage']=[box(divider,y_left,x_front,0),box(stair_x,stair_y,divider,0)]
    landing=[door[0]-g['portico']['doorStoop']['depthFt'],door[1]]
    gx,gy=garage['at']
    apron=[gx-24,gy-12.5,24,23.8]
    # The entire car bay is fed by one frontage lead-in. The actual garage
    # door still faces left into the apron. Site pavement is designed per lot.
    assert apron[1] < gy-garage['width']/2 and apron[1]+apron[3]>gy+garage['width']/2
    return dict(
        archive=receipt['revision'],meshSha256=a['model']['sha256'],revision='8',
        datumFt=[x_front,y_left],omittedSiteNodes=SITE_NODES,
        screen=[L,F,round(R-L,2),round(B-F,2)],heightFt=H,door=door,entry=landing,
        garage=[garage],court=dict(apron=apron,driveStart=[gx-13.1,apron[1]],driveWidth=14,driveFace='front'),
        note='Conditioned area is measured from the verified study plates minus the traced garage and its access stair. The optional loft and rear porch are excluded. Dimensions are nominal from the listing trace.',
        plan=dict(revision=8,note='Both sheets are the original-source generator output paired to this placement revision.',beds=5,floors=floors))


if __name__=='__main__':
    print(json.dumps(compile_registration(Path(sys.argv[1])),indent=2))
