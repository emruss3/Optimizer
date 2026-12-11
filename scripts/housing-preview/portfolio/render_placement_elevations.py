"""Render true orthographic elevations from the GLBs used in 3D lot placement.

blender -b --python-exit-code 1 --python render_placement_elevations.py -- PLACEMENT_DIR SLUG [SLUG ...]
Requires Blender with the Cycles CPU renderer. Writes WebP images. Set
PORTFOLIO_ELEVATION_SAMPLES to use more Cycles samples.
"""
import hashlib
import json
import math
import os
import pathlib
import sys
import bpy
from mathutils import Matrix, Vector

root, *slugs = sys.argv[sys.argv.index('--') + 1:]
root = pathlib.Path(root)
output = root / 'elevations'
output.mkdir(exist_ok=True)
manifest=output/'manifest.json'
entries=json.loads(manifest.read_text()) if manifest.exists() else {}
digest=lambda path:hashlib.sha256(path.read_bytes()).hexdigest()
faces = {'front': (0, -1), 'right': (1, 0), 'back': (0, 1), 'left': (-1, 0)}

for entry in slugs:
    stem = entry if '-v' in entry else entry + '-v1'
    bpy.ops.wm.read_factory_settings(use_empty=True)
    asset=root / f'{stem}.glb'
    registration=None
    if stem == 'gh01-v8':
        spec=pathlib.Path(__file__).resolve().parents[3]/'src/features/site-plan/housing/warwickVerifiedPlacement.json'
        registration=json.loads(spec.read_text())
        asset=root.parent/'generator-reviews'/'gh01'/registration['archive']/'Warwick-generated.glb'
        if digest(asset)!=registration['meshSha256']:
            raise ValueError('Warwick source mesh does not match the registered model')
    bpy.ops.import_scene.gltf(filepath=str(asset))
    scene = bpy.context.scene
    if registration:
        for name in registration['omittedSiteNodes']:
            bpy.data.objects.remove(bpy.data.objects[name],do_unlink=True)
        front,left=registration['datumFt']
        transform=Matrix.Translation(Vector((-left*.3048,front*.3048,0))) @ Matrix.Rotation(-math.pi/2,4,'Z')
        for ob in tuple(scene.objects):
            if ob.parent is None:
                ob.matrix_world=transform @ ob.matrix_world
        bpy.context.view_layer.update()
    bounds = [o.matrix_world @ Vector(v) for o in scene.objects if o.type == 'MESH' for v in o.bound_box]
    centre = Vector(tuple((max(v[i] for v in bounds) + min(v[i] for v in bounds)) / 2 for i in range(3)))
    height = max(v.z for v in bounds) - min(v.z for v in bounds)
    world = bpy.data.worlds.new('Elevation paper')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = (.78, .81, .79, 1)
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = .8
    sun = bpy.data.lights.new('Directional key', 'SUN')
    sun.energy = 1.6
    sun.angle = .085
    key = bpy.data.objects.new('Directional key', sun)
    scene.collection.objects.link(key)
    camera = bpy.data.objects.new('Orthographic elevation', bpy.data.cameras.new('Orthographic elevation'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = 'ORTHO'
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = int(os.environ.get('PORTFOLIO_ELEVATION_SAMPLES', '48'))
    scene.cycles.use_denoising = False
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 4
    scene.render.resolution_x, scene.render.resolution_y = 1100, 606
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.quality = 88
    for face, (x, y) in faces.items():
        camera.location = centre + Vector((x * 80, y * 80, 0))
        camera.rotation_euler = (centre - camera.location).to_track_quat('-Z', 'Y').to_euler()
        across = 1 if x else 0
        width = max(v[across] for v in bounds) - min(v[across] for v in bounds)
        camera.data.ortho_scale = max(width * 1.16, height * 1.24 * 1100 / 606)
        key.rotation_euler = Vector((-x - y*.45, -y + x*.45, -.8)).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = str(output / f'{stem}-{face}.webp')
        bpy.ops.render.render(write_still=True)
    entries[stem]={
        'meshSha256':digest(asset),
        'elevations':{face:digest(output/f'{stem}-{face}.webp') for face in faces},
    }
    manifest.write_text(json.dumps(entries,indent=2)+'\n')
