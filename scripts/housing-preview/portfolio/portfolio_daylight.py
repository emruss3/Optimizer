"""Reusable daylight staging for the same placement geometry the planner uses."""
from pathlib import Path
import math

import bpy

ASSETS=Path(__file__).resolve().parent.parent/'gladeview-source'/'assets'


def finish_map(mat, color_file, normal_file, metres, normal_strength):
    """Supply metre-scaled turf and concrete rather than uniform noise only."""
    tree=mat.node_tree
    N,L=tree.nodes,tree.links
    bs=N.get('Principled BSDF')
    coord=N.new('ShaderNodeTexCoord')
    world=N.new('ShaderNodeVectorMath')
    world.operation='SCALE'
    L.new(coord.outputs['Object'],world.inputs[0])
    world.inputs['Scale'].default_value=1/metres
    normal=N.new('ShaderNodeTexImage')
    normal.image=bpy.data.images.load(str(ASSETS/normal_file),check_existing=True)
    normal.image.colorspace_settings.name='Non-Color'
    texture=N.new('ShaderNodeTexImage')
    texture.image=bpy.data.images.load(str(ASSETS/color_file),check_existing=True)
    for node in (texture,normal):
        node.extension='REPEAT'
        L.new(world.outputs[0],node.inputs['Vector'])
    base=bs.inputs['Base Color']
    inherited=base.links[0].from_socket if base.is_linked else None
    mix=N.new('ShaderNodeMixRGB')
    mix.blend_type='MIX'
    mix.inputs[0].default_value=.34
    if inherited:
        L.new(inherited,mix.inputs[1])
    else:
        mix.inputs[1].default_value=tuple(base.default_value)
    L.new(texture.outputs['Color'],mix.inputs[2])
    L.new(mix.outputs[0],base)
    # World XY projection on horizontal site surfaces. The maps are OpenGL
    # convention, with the unmapped face normal pointing toward world +Z.
    decoded=N.new('ShaderNodeNormalMap')
    decoded.space='WORLD'
    decoded.inputs['Strength'].default_value=normal_strength
    L.new(normal.outputs['Color'],decoded.inputs['Color'])
    L.new(decoded.outputs['Normal'],bs.inputs['Normal'])


def landscape(light, xmin, xmax, rear):
    """Put layered edge screening and lower understory behind the façade."""
    stride=4.35
    for i in range(max(7,math.ceil((xmax-xmin+35)/stride))):
        x=xmin-15+stride*i+light.rng.uniform(-.8,.8)
        y=rear+light.rng.uniform(4.6,13.5)
        h=light.rng.uniform(7.7,13.5)
        radius=light.rng.uniform(2.35,3.55)
        light.taper((x,y,-.02),(x+.38,y+.13,h*.92),h*.021,.031)
        for j in range(15):
            t=j/14
            angle=j*2.399963
            r=radius*(.28+.61*math.sin(t*math.pi*.91))
            xx=x+r*math.cos(angle)
            yy=y+r*math.sin(angle)
            zz=h*(.47+.55*t)+light.rng.uniform(-.20,.18)
            light.taper((x+.12,y,zz*.67),(xx,yy,zz),.047,.011)
            light.leaves(xx,yy,zz,radius*.66,415,.15)
        for j in range(4):
            light.leaves(x+light.rng.uniform(-2,2),y-1.1,1.7,1.36,400,.105)


def use_environment(scene, lighting):
    for mat in lighting.fields:
        if mat.name.startswith('grass'):
            finish_map(mat,'mown-grass.jpg','mown-grass_n.jpg',1.85,.22)
        elif mat.name.startswith('concrete'):
            finish_map(mat,'concrete.jpg','concrete_n.jpg',2.3,.10)
    world=scene.world.node_tree
    image=world.nodes.new('ShaderNodeTexEnvironment')
    image.image=bpy.data.images.load(str(ASSETS/'daylight.hdr'),check_existing=True)
    coords=world.nodes.new('ShaderNodeTexCoord')
    rotate=world.nodes.new('ShaderNodeVectorRotate')
    rotate.rotation_type='Z_AXIS'
    rotate.inputs['Angle'].default_value=1.08
    world.links.new(coords.outputs['Normal'],rotate.inputs['Vector'])
    world.links.new(rotate.outputs[0],image.inputs['Vector'])
    mix=next(n for n in world.nodes if n.type=='MIX_SHADER')
    # Keep the bright daylight sky visible in camera while using a measured
    # HDR environment for actual interreflection in the glass.
    diffuse=mix.inputs[1].links[0].from_node
    world.links.new(image.outputs['Color'],diffuse.inputs['Color'])
    diffuse.inputs['Strength'].default_value=.63
