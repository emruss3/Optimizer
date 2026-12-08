"""Add the high-contrast wall, ironwork and entry profiles from the Harpeth reference.

blender -b --python-exit-code 1 --python refine_harpeth_reference.py -- PLACEMENT_DIR
The original study's windows, footprint, garage court and entry stay fixed.
"""
from pathlib import Path
import sys

import bpy

root = Path(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root / 'br02-v4.glb'))

def material(name, color, roughness, metallic=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shade = mat.node_tree.nodes.get('Principled BSDF')
    shade.inputs['Base Color'].default_value = (*color, 1)
    shade.inputs['Roughness'].default_value = roughness
    shade.inputs['Metallic'].default_value = metallic
    return mat

wall = material('Harpeth ivory painted brick with shallow mineral relief', (.865, .856, .817), .79)
source = next(m for m in bpy.data.materials if m.name.startswith('Regional ashlar'))

def copy_relief(target, source_material, strength):
    bump = next(n for n in source_material.node_tree.nodes if n.type == 'NORMAL_MAP')
    nodes = target.node_tree.nodes
    links = target.node_tree.links
    normal_image = nodes.new('ShaderNodeTexImage')
    normal_image.image = bump.inputs['Color'].links[0].from_node.image
    normal = nodes.new('ShaderNodeNormalMap')
    normal.inputs['Strength'].default_value = strength
    links.new(normal_image.outputs['Color'], normal.inputs['Color'])
    links.new(normal.outputs['Normal'], nodes.get('Principled BSDF').inputs['Normal'])

copy_relief(wall, source, .23)

graphite = material('Harpeth graphite iron windows', (.027, .031, .030), .44, .29)
limestone = material('Harpeth carved cream entrance cornice', (.77, .735, .653), .71)
shadow = material('Harpeth portico cornice recess', (.34, .305, .25), .74)
slate = material('Harpeth charcoal slate roof', (.048, .061, .069), .83)
copy_relief(slate, bpy.data.materials['roof'], .58)

for obj in list(bpy.context.scene.objects):
    if obj.type != 'MESH':
        continue
    for slot in obj.material_slots:
        name = slot.material.name if slot.material else ''
        if name.startswith('Regional ashlar') or name == 'Garage masonry':
            slot.material = wall
        elif name in ('black', 'frame', 'Front aged blackened bronze', 'Estate bronze joinery'):
            slot.material = graphite
        elif name in ('roof', 'Accessory roof shingles') or 'extended slate plane' in obj.name:
            slot.material = slate

def profile(name, a, b, mat):
    unit = .3048
    q = [(x + X) * .5 * unit for x, X in zip(a, b)]
    bpy.ops.mesh.primitive_cube_add(size=1, location=q)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = [(X - x) * unit for x, X in zip(a, b)]
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    bevel = obj.modifiers.new('Tool cut edge', 'BEVEL')
    bevel.width = .011
    bevel.segments = 2

# Preserve the porch's tested nose while making its cornice and support visible
# as separate masses. All elements are inside the existing screened entry.
profile('Harpeth portico built limestone beam', (47.06,.79,9.55), (59.65,1.58,10.31), limestone)
profile('Harpeth portico underside joint', (46.93,.76,9.63), (59.78,.83,9.75), shadow)
profile('Harpeth portico projecting flat crown', (46.85,.71,10.24), (59.86,1.47,10.44), limestone)
for x in (47.98, 58.66):
    profile('Harpeth pier crown molding', (x-.56,.89,9.40), (x+.56,2.04,9.59), limestone)
    profile('Harpeth pier base molding', (x-.53,.92,1.44), (x+.53,1.99,1.68), limestone)

bpy.ops.export_scene.gltf(filepath=str(root / 'br02-v5.glb'), export_format='GLB',
                         export_texcoords=True, export_normals=True, export_extras=True)
