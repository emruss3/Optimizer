"""Optional dormer reflection color diagnostic, independent of realism scoring."""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image


def swatches(path, quad):
    source=np.asarray(Image.open(path).convert('RGB').resize((768,572),Image.Resampling.LANCZOS))
    unit=[(0,0),(0,1),(1,1),(1,0)]
    system=[];targets=[]
    for (u,v),(x,y) in zip(unit,quad):
        system.extend([(u,v,1,0,0,0,-x*u,-x*v),(0,0,0,u,v,1,-y*u,-y*v)])
        targets.extend((x,y))
    k=np.linalg.solve(system,targets)
    def samples(vmin,vmax):
        U,V=np.meshgrid(np.linspace(.064,.942,112),np.linspace(vmin,vmax,32))
        W=k[6]*U+k[7]*V+1
        X=np.rint((k[0]*U+k[1]*V+k[2])/W).astype(int)
        Y=np.rint((k[3]*U+k[4]*V+k[5])/W).astype(int)
        return source[Y,X]
    colors={}
    for name,vmin,vmax in [('head',.12,.36),('sill',.61,.9)]:
        rgb=samples(vmin,vmax).reshape(-1,3).astype(float)
        luma=rgb@[.2126,.7152,.0722]
        rgb=rgb[luma>np.quantile(luma,.48)]
        median=np.median(rgb,axis=0)
        colors[name]={'medianRgb':median.round(1).tolist(),
                      'blueMinusGreen':round(float(median[2]-median[1]),1),
                      'greenMinusBlue':round(float(median[1]-median[2]),1)}
    return colors


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('photo',type=Path);p.add_argument('previous',type=Path)
    p.add_argument('replay',type=Path);p.add_argument('report',type=Path)
    a=p.parse_args()
    fits=json.loads(a.report.read_text())['sourceLandmarkFits']
    d=next(f for f in fits if f['part']=='garage-dormer')
    print(json.dumps({'source':swatches(a.photo,d['sourcePx']),
                      'previous':swatches(a.previous,d['meshPx']),
                      'replay':swatches(a.replay,d['meshPx'])},indent=2))
