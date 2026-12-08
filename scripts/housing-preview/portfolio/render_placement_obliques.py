"""Render a standard eye-level three-quarter review from each exact placed GLB.

blender -b --python-exit-code 1 --python render_placement_obliques.py -- PLACEMENT_DIR [SLUG-REV ...]
With no explicit slugs, use the highest asset revision per design. Emits WebP images
and SHA-256 receipts. An existing image is reused only when its full receipt matches
the model, render recipe and file hash. Set PORTFOLIO_OBLIQUE_THREADS to cap CPU use.
For the app, set PORTFOLIO_OBLIQUE_MANIFEST to the portfolioObliqueReceipts.json path.
"""
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

root, *stems = sys.argv[sys.argv.index('--') + 1:]
root = Path(root)
pattern = re.compile(r'([a-z]{2}\d{2})-v(\d+)')
if not stems:
    versions = {}
    for entry in root.glob('*.glb'):
        m = pattern.fullmatch(entry.stem)
        if m:
            versions[m[1]] = max(versions.get(m[1], 0), int(m[2]))
    stems = [f'{s}-v{v}' for s, v in sorted(versions.items())]
if not stems or any(not pattern.fullmatch(stem) for stem in stems):
    raise ValueError('At least one valid placement model revision is required')

out = root / 'obliques'
out.mkdir(exist_ok=True)
manifest = Path(os.environ.get('PORTFOLIO_OBLIQUE_MANIFEST', str(out / 'manifest.json')))
entries = json.loads(manifest.read_text()) if manifest.exists() else {}
width, height = 1100, 606
samples = 20
recipe = 'street-oblique-v1'
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()

for stem in stems:
    # The inward-facing Warwick garage is hidden from the standard east approach.
    # For the courtyard arrangement, face its west door from the actual approach.
    slug, rev = pattern.fullmatch(stem).groups()
    azimuth = -32 if slug == 'gh01' and int(rev) >= 5 else 32
    model, image = root / (stem + '.glb'), out / (stem + '.webp')
    mesh_sha = digest(model)
    previous = entries.get(stem, {})
    if (previous.get('meshSha256') == mesh_sha and previous.get('recipe') == recipe and previous.get('azimuthDeg') == azimuth
            and image.exists() and digest(image) == previous.get('imageSha256')):
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(model))
    sc = bpy.context.scene
    meshes = [o for o in sc.objects if o.type == 'MESH']
    bounds = [o.matrix_world @ Vector(v) for o in meshes for v in o.bound_box]
    lowest = Vector(tuple(min(v[i] for v in bounds) for i in range(3)))
    highest = Vector(tuple(max(v[i] for v in bounds) for i in range(3)))
    size = highest - lowest
    centre = (lowest + highest) / 2

    world = bpy.data.worlds.new('Review skylight')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (.75, .82, 1., 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = .42
    sc.world = world
    vc = sc.view_settings
    vc.view_transform = 'AgX'
    vc.look = 'AgX - Medium High Contrast'

    lamp = bpy.data.lights.new('Oblique sun', 'SUN')
    lamp.energy = 2.6
    lamp.angle = math.radians(4)
    lamp.color = (1, .91, .82)
    sun = bpy.data.objects.new('Oblique sun', lamp)
    sc.collection.objects.link(sun)
    sun.rotation_euler = Vector((-.68, .88, -1.)).to_track_quat('-Z', 'Y').to_euler()

    # The fixed horizontal view exposes front projections and the right side at
    # normal pedestrian height. Distance adapts solely to fit the full model.
    camera = bpy.data.objects.new('Street right', bpy.data.cameras.new('Street right'))
    sc.collection.objects.link(camera)
    sc.camera = camera
    camera.data.lens = 48
    sc.render.resolution_x, sc.render.resolution_y = width, height
    sc.render.resolution_percentage = 100
    deviation = math.radians(azimuth)
    outward = Vector((math.sin(deviation), -math.cos(deviation), 0))
    target_z = lowest.z + size.z * .44
    target = Vector((centre.x, centre.y, target_z))
    eye = lowest.z + 1.76
    # Exact transformed mesh vertices are used for camera fit rather than the
    # union of axis-aligned boxes, which would over-dolly on angled materials.
    positions = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
    distance = max(size.x, size.y, size.z) * .75
    for _ in range(45):
        camera.location = Vector((centre.x, centre.y, eye)) + distance * outward
        camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()
        projected = [world_to_camera_view(sc, camera, p) for p in positions]
        if all(.075 <= p.x <= .925 and .11 <= p.y <= .91 and p.z > 0 for p in projected):
            break
        distance *= 1.09
    else:
        raise RuntimeError(f'Could not frame {stem} without cropping')
    # A neutral ground plane provides contact shadows but makes no claim about
    # a real parcel, driveway or terrain. Drop it to actual model ground.
    bpy.ops.mesh.primitive_plane_add(size=max(220, distance * 5),
            location=(centre.x, centre.y, -.008))
    plane = bpy.context.object
    matte = bpy.data.materials.new('Neutral warm grade')
    matte.diffuse_color = (.52, .49, .44, 1)
    plane.data.materials.append(matte)

    sc.render.engine = 'CYCLES'
    sc.cycles.samples = samples
    sc.cycles.adaptive_threshold = .1
    sc.cycles.use_denoising = False
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = int(os.environ.get('PORTFOLIO_OBLIQUE_THREADS', '2'))
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = 'WEBP'
    sc.render.image_settings.color_mode = 'RGB'
    sc.render.image_settings.quality = 88
    sc.render.filepath = str(image)
    bpy.ops.render.render(write_still=True)

    entries[stem] = {
        'meshSha256': mesh_sha, 'imageSha256': digest(image),
        'recipe': recipe, 'azimuthDeg': azimuth, 'lensMm': 48,
        'eyeHeightM': 1.76, 'width': width, 'height': height,
    }
    manifest.write_text(json.dumps(entries, indent=2, sort_keys=True) + '\n')
