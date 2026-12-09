"""Illustrative daylight review of the exact exported Dogwood facade mesh."""
from collections import defaultdict
from pathlib import Path
import math
import random
import sys

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
import lighting as L

root=Path(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/'mj01-v8.glb'))
sc=bpy.context.scene
ft=.3048
def F(n):return n*ft
r=random.Random(350)
L.rng=random.Random(31);L.fx={};L.fields=defaultdict(lambda:([],[]))
L.pad('grass',(106,130,68),-65,-100,160,190,z=-.018,thick=.12)
L.pad('asphalt',(70,72,73),-65,F(-47),160,F(12),z=.003)
L.pad('concrete',(174,171,160),-65,F(-35),160,F(4),z=.01)
# Illustrative hardscape follows both registered garage thresholds.
L.slab('concrete',(183,177,165),[(F(17.5),F(-31),.006),(F(46),F(-31),.006),
       (F(44),F(-8),.015),(F(43.4),F(.005),.018),(F(21.6),F(.005),.018),
       (F(21.55),F(-10),.01)],.03)
L.pad('concrete',(182,176,164),F(14.78),F(-12.0),F(5.12),F(8.1),z=.013,thick=.035)
L.pad('soil',(74,62,48),F(-1),F(-5.35),F(14.08),F(4.5),z=.006)
for x,y,z,s in [(.1,-4.42,.68,1.06),(2,-4.41,.55,.96),(3.65,-4.31,.42,1.02),
                (6.4,-4.59,.51,.96),(9.4,-4.36,.58,1.07),(11.6,-4.39,.53,.9),
                (20.85,-4.29,.39,.9),(44.6,-.1,.62,1.25),(46.6,-.1,1,1.6)]:
    L.leaves(F(x),F(y),F(z),F(s),1150,.024)
for x,y,h,rad in [(-4,11,33,11),(-12,30,36,12),(-15,3,29,10),(48,13,35,11),(56,20,37,12),(44,39,41,13),(29,48,47,12),(-12,45,40,10)]:
    x,y,h,rad=map(F,(x,y,h,rad))
    rootv=(x,y,-.01);top=(x+.30,y-.18,.90*h)
    L.taper(rootv,top,.095,.018)
    for j in range(19):
        t=j/18;ang=j*2.395;v=rad*(.47+.29*math.sin(t*3.1))
        a,b=x+v*math.cos(ang),y+v*math.sin(ang);z=h*(.36+.57*t)
        L.taper((x,y,z-.72),(a,b,z),.025,.004)
        L.leaves(a,b,z,rad*r.uniform(.39,.55),840,.055)
# Out-of-shot foliage is visible through actual specular reflection rays.
# The lenses still see the same model and no image is composited onto its panes.
for x,y,h,radius in [(-20,-98,27,12),(4,-104,35,13),(24,-104,32,12),(44,-105,34,13),(63,-101,29,12)]:
    for j in range(17):
        q=j*2.39996
        off=radius*.50*math.sqrt(j/16.)
        L.leaves(F(x+off*math.cos(q)),F(y+off*math.sin(q)),F(h*(.46+.55*j/16)),
                 F(radius*.45),740,.060)
L.finish_scene(sc,L.fields,rich=True)
dl=bpy.data.lights.new('Street daylight','SUN');dl.energy=2.9;dl.angle=.068
o=bpy.data.objects.new(dl.name,dl);sc.collection.objects.link(o)
o.rotation_euler=Vector((.60,.57,-.99)).to_track_quat('-Z','Y').to_euler()
cd=bpy.data.cameras.new('Dogwood daylight');o=bpy.data.objects.new(cd.name,cd);sc.collection.objects.link(o);sc.camera=o
sc.render.engine='CYCLES';sc.cycles.samples=24;sc.cycles.adaptive_threshold=.065
sc.cycles.use_denoising=False
sc.cycles.transmission_bounces=8
sc.render.threads_mode='FIXED';sc.render.threads=5
sc.view_settings.view_transform='AgX';sc.view_settings.look='AgX - Medium High Contrast';sc.view_settings.exposure=.37
sc.render.image_settings.file_format='WEBP';sc.render.image_settings.quality=92
for name,pos,look,lens,w,h in [('street',(22,-79,5.8),(22,2,14.6),51,1410,950),
                             ('entry',(29,-44,6.0),(16,-.3,9.8),53,930,830),
                             ('window',(34,-32,15.4),(32.5,0,15.3),90,920,720)]:
    sc.cycles.samples=220 if name=='window' else 96
    sc.cycles.adaptive_threshold=.015 if name=='window' else .025
    o.location=Vector(pos)*ft
    o.rotation_euler=(Vector(look)*ft-o.location).to_track_quat('-Z','Y').to_euler();cd.lens=lens
    sc.render.resolution_x=w;sc.render.resolution_y=h;sc.render.filepath=str(root/f'{name}.webp')
    bpy.ops.render.render(write_still=True)
