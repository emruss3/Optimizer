"""Package native street renders against the exact active placement releases.

This step accepts only 3840×2160 Cycles outputs with a mesh-hash receipt.
Use it after visual approval, and check the changes in the catalog before push.
"""
from hashlib import sha256
from pathlib import Path
import argparse
import json
import re

from PIL import Image

STEM = re.compile(r'(?P<slug>[a-z]{2}\d{2})-v(?P<rev>[1-9]\d*)')
ROOT = Path('public/home-designs/middle-tennessee')


def digest(path: Path):
    return sha256(path.read_bytes()).hexdigest()


def publish(staging: Path, stems: list[str]):
    manifest = ROOT / '4k/render-manifest.json'
    receipts = json.loads(manifest.read_text())
    jobs = []
    for stem in stems:
        m = STEM.fullmatch(stem)
        if not m:
            raise ValueError(f'Bad placement name: {stem}')
        slug, version = m.groups()
        folder = staging / slug
        receipt = json.loads((folder / 'street-3840.receipt.json').read_text())
        mesh = ROOT / 'placement' / f'{stem}.glb'
        if receipt['model'] != mesh.name or receipt['model_sha256'] != digest(mesh):
            raise ValueError(f'Render receipt does not match {mesh}')
        with Image.open(folder / 'street-3840.jpg') as source:
            if source.size != (3840, 2160) or (receipt['width'], receipt['height']) != source.size:
                raise ValueError(f'Expected native UHD render for {stem}')
            image = source.convert('RGB')
        jobs.append((slug, version, receipt, image))
    for slug, version, receipt, image in jobs:
        full = ROOT / '4k' / f'{slug}.webp'
        thumb = ROOT / f'{slug}.webp'
        image.save(full, quality=92, method=6)
        image.thumbnail((1000,563), Image.Resampling.LANCZOS)
        image.save(thumb, quality=88, method=6)
        receipt.update(placement_revision=version, image_sha256=digest(full),
                       image_bytes=full.stat().st_size, thumbnail_sha256=digest(thumb))
        receipts[slug] = receipt
        print(f'{slug}-v{version} | {receipt["image_bytes"]} bytes')
    manifest.write_text(json.dumps(receipts,indent=2)+'\n')


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('staging',type=Path)
    parser.add_argument('models',nargs='+')
    args=parser.parse_args()
    publish(args.staging,args.models)
