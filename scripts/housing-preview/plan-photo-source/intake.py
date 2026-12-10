"""Compile reviewed plan/photo traces without reading a catalog model."""
import argparse
from hashlib import sha256
from html import escape
import json
import math
from pathlib import Path
from statistics import median
import subprocess
from interior import compile_interior, draw_layer
from facade_math import sash_layout, segmental_arch

HERE = Path(__file__).resolve().parent


def edges(ring):
    return zip(ring, ring[1:] + ring[:1])


def point_on(wall, station):
    a, b, length = (wall[key] for key in ('a', 'b', 'lengthFt'))
    return [x + (y - x) * station / length for x, y in zip(a, b)]


def compile_trace(profile, hashes):
    if set(profile['sources'].values()) != set(hashes) or len(hashes) != len(profile['sources']):
        raise ValueError('Supply every original photo and floor-plan sheet, unchanged.')
    d = dict(profile)
    d.update(levels=[], elevations=[], openings=[], partitions=[], labels=[], panePatterns={})
    d.update(wallFt=.56, slabFt=.5, requiredRoofNames=[r['name'] for r in d['roofs']] +
             ([] if d['porch'].get('roofless') else ['Porch roof']))
    joinery=profile.get('sourceJoinery',{})
    unseen=set(joinery)
    for story, floor in enumerate(profile['levels']):
        x0, y0 = floor['origin']
        X, Y = floor.get('originFt', [0, 0])
        sf = floor['ftPerPx']

        def plan(x, y):
            return [X + (x - x0) * sf, Y + (y0 - y) * sf]

        ring = [plan(*v) for v in floor['outline']]
        area = abs(sum(x*Y-y*X for (x,y),(X,Y) in edges(ring))) / 2
        level = {k: floor[k] for k in ('id', 'baseFt', 'wallTopFt')}
        d['levels'].append(dict(level, outlineFt=ring, grossStudySf=area))
        d['partitions'].append([[plan(*a[:2]), plan(*a[2:])] for a in floor['partitions']])
        d['labels'].append([[name, plan(x, y)] for name, x, y in floor['labels']])
        remaining = set(range(len(floor['openings'])))
        for wall, (a, b) in enumerate(edges(ring)):
            length = math.dist(a, b)
            axis = int(abs(a[0] - b[0]) < .00001)
            if length < .1 or (a[0] != b[0] and a[1] != b[1]):
                raise ValueError(f'Invalid plan wall {story}/{wall}')
            px = floor['outline'][wall][axis]
            w = dict(story=story, wall=wall, a=a, b=b, lengthFt=length,
                     bottomFt=floor['baseFt'], topFt=floor.get('wallTopOverridesFt',{}).get(str(wall),floor['wallTopFt']), openings=[])
            for idx, (host, lo, hi, kind, label, sill, height, cols, rows, style) in enumerate(floor['openings']):
                if host != wall:
                    continue
                remaining.remove(idx)
                other = floor['outline'][(wall+1)%len(ring)][axis]
                if not (min(px,other) <= lo < hi <= max(px,other)):
                    raise ValueError(f'{label} is outside its plan host')
                offset, end = sorted((abs(lo-px)*sf, abs(hi-px)*sf))
                if sill < 0 or w['bottomFt'] + sill + height > w['topFt']:
                    raise ValueError(f'{label} exceeds its storey')
                oid = f'S{story}-W{wall}-O{idx}'
                opening = dict(id=oid, offsetFt=offset, widthFt=end-offset, heightFt=height, sillFt=sill,
                               wall=wall, story=story, kind=kind, label=label, style=style,
                               cols=cols, rows=rows)
                if label in joinery:
                    unseen.remove(label)
                    spec=joinery[label]
                    if 'sashes' in spec:
                        if kind!='window':
                            raise ValueError(f'Sashes assigned to a non-window: {label}')
                        opening['sashes']=spec['sashes']
                        opening['liteLayout']=sash_layout(end-offset,height,spec['sashes'])
                    if 'archRiseFt' in spec:
                        if kind!='door':
                            raise ValueError(f'Door arch assigned to a non-door: {label}')
                        rise=spec['archRiseFt']
                        opening['archProfile']=segmental_arch((end+offset)/2,end-offset,height-rise,height,pieces=24)
                    opening['joinery']=spec
                d['openings'].append(opening)
                w['openings'].append(opening)
                if kind == 'window':
                    d['panePatterns'][oid] = {'confidence': 'Facade reference' if style else 'Inferred'}
            w['openings'].sort(key=lambda j:j['offsetFt'])
            for i, o in enumerate(w['openings']):
                if i and o['offsetFt'] < prev - .000001:
                    raise ValueError('Two openings overlap')
                prev = o['offsetFt'] + o['widthFt']
            d['elevations'].append(w)
        if remaining:
            raise ValueError(f'Unknown wall host on {floor["id"]}')
    if 'interior' in profile:
        d['interior']=compile_interior(d,profile)
    if unseen:
        raise ValueError(f'Missing source joinery hosts: {sorted(unseen)}')
    return d


def calibrated_materials(model, exterior):
    """Sample registered surface patches. Prior colors constrain shadows and glare."""
    from PIL import Image
    with Image.open(exterior) as photo:
        image=photo.convert('RGB')
        evidence={}
        for role, box in model.get('photoMaterialPatches', {}).items():
            x0,y0,x1,y1=box
            if not (0<=x0<x1<=1 and 0<=y0<y1<=1):
                raise ValueError(f'Invalid photo patch for {role}')
            p=image.crop((round(x0*image.width),round(y0*image.height),
                          round(x1*image.width),round(y1*image.height)))
            pixels=list(p.get_flattened_data() if hasattr(p,'get_flattened_data') else p.getdata())
            if len(pixels)<40:
                raise ValueError(f'Insufficient photo evidence for {role}')
            usable=[px for px in pixels if all(10<v<246 for v in px)]
            filtered=len(usable)>=max(40,len(pixels)//2)
            sample=usable if filtered else pixels
            sampled=[round(median(pixel[k] for pixel in sample)) for k in range(3)]
            nominal=model['materials'][role]
            # Keep the render in a bounded albedo range while retaining hue from the photo.
            model['materials'][role]=[round(n*.66+max(n-45,min(n+45,v))*.34) for n,v in zip(nominal,sampled)]
            evidence[role]={'normalizedPatch':box,'sampledSrgb':sampled,'calibratedSrgb':model['materials'][role],
                            'totalPixels':len(pixels),'usedPixels':len(sample),
                            'quality':'filtered' if filtered else 'fallback clipped patch'}
    model['photoMaterialEvidence']=evidence


def draw(model, out):
    def line(a,b,style):
        return f'<line x1="{a[0]:.5f}" y1="{-a[1]:.5f}" x2="{b[0]:.5f}" y2="{-b[1]:.5f}" {style}/>'
    def points(r):
        return ' '.join(f'{x:.5f},{-y:.5f}' for x,y in r)
    for story, level in enumerate(model['levels']):
        outline=level['outlineFt']
        xs, ys=zip(*outline)
        detail=model.get('interior')
        exterior=[p for e in detail['floors'][story]['outdoors'] for p in e['ring']] if detail else []
        xx,yy=zip(*outline,*exterior)
        view=f'{min(xx)-5} {-max(yy)-8} {max(xx)-min(xx)+10} {max(yy)-min(yy)+18}'
        parts=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}" font-family="sans-serif">',
               f'<polygon points="{points(outline)}" fill="#eeebe4" stroke="#2c3031" stroke-width=".46"/>']
        for axis in (0,1):
            first,last=(min(xs),max(xs)) if axis==0 else (min(ys),max(ys))
            if axis==0:
                a,b=(first,min(ys)-2),(last,min(ys)-2)
                label=((first+last)/2,-min(ys)+1.78)
            else:
                a,b=(min(xs)-2,first),(min(xs)-2,last)
                label=(min(xs)-3,-(first+last)/2)
            parts.append(line(a,b,'stroke="#777e82" stroke-width=".06"'))
            delta=last-first
            for x,y in (a,b):
                parts.append(line((x-.12,y-.12),(x+.12,y+.12),'stroke="#777e82" stroke-width=".075"'))
            parts.append(f'<text x="{label[0]:.4f}" y="{label[1]:.4f}" font-size=".74" text-anchor="middle">{delta:.2f} ft est.</text>')
        if detail:
            parts.extend(draw_layer(detail,story,line))
        else:
            parts.extend(line(a,b,'stroke="#525656" stroke-width=".23"') for a,b in model['partitions'][story])
        for w in model['elevations']:
            if w['story'] != story:
                continue
            for o in w['openings']:
                a,b=(point_on(w,t) for t in (o['offsetFt'],o['offsetFt']+o['widthFt']))
                color='#906849' if o['kind']=='door' and detail else '#438daa'
                parts.append(line(a,b,f'data-opening="{o["id"]}" data-kind="{o["kind"]}" stroke="{color}" stroke-width=".46"'))
        if not detail:
            s=model['stair']; x,y=s['x'],s['y']
            for i in range(15):
                t=s['runFt']*i/14
                a,b=((x+t,y),(x+t,y+s['widthFt'])) if s.get('axis')=='x' else ((x,y+t),(x+s['widthFt'],y+t))
                parts.append(line(a,b,'data-stair="shared" stroke="#866955" stroke-width=".11"'))
            parts.extend(f'<text x="{x:.5f}" y="{-y:.5f}" text-anchor="middle" font-size=".9">{escape(n)}</text>'
                         for n,(x,y) in model['labels'][story])
        parts.append(f'<text x="{min(xs):.5f}" y="{-max(yy)-3:.5f}" font-size="1.5">{escape(model["project"])} / {level["id"].title()} level</text>')
        parts.append('<text x="0" y="6" font-size="1.2">STREET / Original listing trace</text></svg>')
        (out / f'{level["id"]}-plan.svg').write_text(''.join(parts))

    for key, sign, axis in [('front',1,0),('right',1,1),('rear',-1,0),('left',-1,1)]:
        segments=[]
        for w in model['elevations']:
            x1,x2=sign*w['a'][axis],sign*w['b'][axis]
            if x1==x2:
                continue
            # These coordination elevations are opening diagrams, not renderings or hidden-line drawings.
            outline=sorted((x1,x2))
            ring=model['levels'][w['story']]['outlineFt']
            ccw=sum(a[0]*b[1]-a[1]*b[0] for a,b in edges(ring))>0
            if (x2>x1)!=ccw:
                continue
            segments.append(f'<rect x="{outline[0]:.5f}" y="{-w["topFt"]:.5f}" width="{outline[1]-outline[0]:.5f}" height="{w["topFt"]-w["bottomFt"]:.5f}" fill="none" stroke="#57534b" stroke-width=".1"/>')
            for o in w['openings']:
                a,b=sorted(sign*point_on(w,t)[axis] for t in (o['offsetFt'],o['offsetFt']+o['widthFt']))
                z=w['bottomFt']+o['sillFt']
                segments.append(f'<rect data-opening="{o["id"]}" x="{a:.5f}" y="{-z-o["heightFt"]:.5f}" width="{b-a:.5f}" height="{o["heightFt"]:.5f}" fill="#a5c1cc" stroke="#57534b" stroke-width=".08"/>')
        coords=[sign*v[axis] for level in model['levels'] for v in level['outlineFt']]
        (out / f'{key}-opening-elevation.svg').write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{min(coords)-2} -32 {max(coords)-min(coords)+4} 38">'+''.join(segments)+'</svg>')


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--profile', type=Path, required=True)
    p.add_argument('--inputs', type=Path, nargs='+', required=True)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--render', action='store_true')
    p.add_argument('--render-interiors', action='store_true')
    p.add_argument('--render-interior-details', action='store_true')
    p.add_argument('--width', type=int, default=1360)
    p.add_argument('--samples', type=int, default=52)
    a=p.parse_args()
    profile=json.loads(a.profile.read_text())
    by_sha={sha256(f.read_bytes()).hexdigest():f for f in a.inputs}
    j=compile_trace(profile,list(by_sha))
    calibrated_materials(j,by_sha[profile['sources']['exterior']])
    a.out.mkdir(parents=True, exist_ok=False)
    (a.out/'geometry.json').write_text(json.dumps(j,indent=2)+'\n')
    draw(j,a.out)
    scripts=[('model.py',[a.width,a.samples,int(a.render)],'model.py'), ('roundtrip.py',[],'roundtrip.py')]
    for on,mode in ((a.render_interiors,'floors'),(a.render_interior_details,'detail')):
        if on:
            if not j.get('interior'):
                raise ValueError('Interior views require a reviewed interior trace')
            scripts.append(('interior_views.py',[a.width,a.samples,mode],
                            'interior_views.py' if mode=='floors' else 'interior_detail_views'))
    for script, args, trace in scripts:
        with (a.out/f'{trace}.log').open('w') as log:
            subprocess.run(['blender','-b','-t','4','--python-exit-code','1','--python',str(HERE/script),'--',
                            str(a.out.resolve()),*map(str,args)],check=True,stdout=log,stderr=subprocess.STDOUT)
    if a.render or a.render_interior_details or a.render_interiors:
        from PIL import Image
        expected={'facade.jpg':a.width} if a.render else {}
        if a.render and j.get('woodlandPresentation') and j.get('secondaryEyeHeightRender',True):
            expected['facade-eye-height.jpg']=min(a.width,1000)
        if a.render_interiors:
            expected.update((f'{name}-interior.jpg',None) for name in ('main','upper'))
        if a.render_interior_details:
            expected.update((f'detail-{view["name"]}.jpg',None) for f in j['interior']['floors'] for view in f['reviewViews'])
        for name,width in expected.items():
            with Image.open(a.out/name) as view:
                full=(view.width if width is not None else max(view.size))
                if full!=(width or a.width) or min(view.size)<16 or view.getbbox() is None:
                    raise ValueError(f'Invalid rendered size/content: {name}: {view.size}')


if __name__=='__main__':
    main()
