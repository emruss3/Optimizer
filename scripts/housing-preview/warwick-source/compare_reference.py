"""Compare same-camera rendered material swatches to the supplied exterior JPG.

This is a diagnostic for Warwick, not a photorealism score. Geometry, shade
and reflections also affect a swatch. Pillow and NumPy are review-only deps.
"""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image

# Fixed regions on the 768 x 572 photo, deliberately inside the material or
# glazing opening. Some swatches retain an actual tree shadow in the source.
REGIONS = {
    'brick_gable': (212, 139, 232, 162),
    'garage_roof': (479, 180, 489, 190),
    'sky': (410, 103, 466, 130),
    'pavers_sun': (260, 389, 295, 402),
    'pavers_mixed_shade': (194, 455, 253, 480),
    'turf': (554, 444, 612, 477),
    'living_glazing': (204, 295, 234, 332),
    'dormer_glazing': (549, 187, 613, 214),
    'entry_glazing': (293, 290, 318, 338),
}

def image_samples(path):
    img=Image.open(path).convert('RGB').resize((768,572),Image.Resampling.LANCZOS)
    stats={}
    for key,box in REGIONS.items():
        c=np.asarray(img.crop(box), dtype=float).reshape(-1,3)
        lum=c @ np.array([.2126,.7152,.0722])
        stats[key]={'medianRgb':np.round(np.median(c,axis=0),1).tolist(),
                    'lumaP15P85':np.round(np.percentile(lum,[15,85]),1).tolist()}
    return stats

def compare(original, before, after):
    source,prior,new=map(image_samples,(original,before,after))
    def error(s,t):
        return round(float(np.linalg.norm(np.array(s['medianRgb'])-t['medianRgb'])),1)
    return {key:{'source':source[key],'previous':prior[key],'replay':new[key],
                 'previousRgbDistance':error(source[key],prior[key]),
                 'replayRgbDistance':error(source[key],new[key])} for key in REGIONS}

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('original',type=Path)
    ap.add_argument('previous',type=Path)
    ap.add_argument('replay',type=Path)
    a=ap.parse_args()
    print(json.dumps(compare(a.original,a.previous,a.replay),indent=2))
