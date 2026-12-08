"""Prepare and verify UHD street renders and lightweight matching thumbnails.

python stage_4k.py EXTRACTED_SOURCE_DIR PUBLIC_PORTFOLIO_DIR [HOUSE_ID ...]
Requires Pillow. No resize is performed on the UHD stills.
"""
import hashlib
import json
import pathlib
import sys

from PIL import Image, ImageFilter

source, destination = map(pathlib.Path, sys.argv[1:3])
homes=('br01','br02','fr01','fr02','gh01','gh02','mj01','mj02','ga01','ga02')
selected=sys.argv[3:] or homes
SIZE=(3840,2160)
destination.mkdir(parents=True,exist_ok=True)
(destination/'4k').mkdir(exist_ok=True)

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

for house in selected:
    assert house in homes,house
    folder=source/house
    receipt=json.loads((folder/'street-3840.receipt.json').read_text())
    assert receipt['renderer']=='Blender Cycles'
    assert (receipt['width'],receipt['height'])==SIZE
    assert digest(folder/receipt['model'])==receipt['model_sha256']
    with Image.open(folder/'street-3840.jpg') as still:
        assert still.size==SIZE, (house,still.size)
        original=still.convert('RGB')
    # Only light pixel-level cleanup. The physical render resolution is preserved.
    frame=Image.blend(original,original.filter(ImageFilter.MedianFilter(3)),.58)
    full=destination/'4k'/f'{house}.webp'
    frame.save(full,quality=78,method=5)
    preview=destination/f'{house}.webp'
    frame.resize((768,432),Image.Resampling.LANCZOS).save(preview,quality=85,method=5)
    with Image.open(full) as final:
        assert final.size==SIZE
        final.load()
    with Image.open(preview) as thumb:
        assert thumb.size==(768,432)
        thumb.load()
    receipt.update({'image_sha256':digest(full),'image_bytes':full.stat().st_size,'thumbnail_sha256':digest(preview)})
    (folder/'asset.receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
    print(house, full.stat().st_size, preview.stat().st_size, flush=True)

manifest_path=destination/'4k'/'render-manifest.json'
manifest=json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
for house in selected:
    receipt=json.loads((source/house/'asset.receipt.json').read_text())
    name=receipt['model']
    if name.startswith(house+'-v') and name.endswith('.glb') and name[len(house)+2:-4].isdigit():
        receipt['placement_revision']=name[len(house)+2:-4]
    manifest[house]=receipt
if manifest.keys() >= set(homes):
    manifest_path.write_text(json.dumps({h:manifest[h] for h in homes},indent=2)+'\n')

    # The application only labels a still "placed-model" when its SHA and
    # revision match the selected mesh. Skip the app manifest for ad hoc stages.
    repo = pathlib.Path(__file__).resolve().parents[3]
    if destination.resolve() == repo/'public/home-designs/middle-tennessee':
        exact = {slug: {'revision': r['placement_revision'], 'meshSha256': r['model_sha256']}
                 for slug, r in manifest.items() if 'placement_revision' in r}
        client = repo/'src/features/site-plan/housing/portfolioStreetRenderReceipts.json'
        client.write_text(json.dumps(exact, indent=2)+'\n')
