"""Compile the seven Middle Tennessee placement variants from the building-only 4K sources.

  blender -b --python-exit-code 1 --python build_placement_variants.py -- DETAIL_ARCHIVE_DIR REVISION_ARCHIVE_DIR OUTPUT_DIR
  python compact_placement_textures.py OUTPUT_DIR

The input directories are extracted archives. DETAIL_ARCHIVE_DIR has slug/building.glb
and REVISION_ARCHIVE_DIR has the named house folders with Exterior_Model.glb.
Check the printed source SHA-256 values against the 4K render manifest.
The output excludes site entourage. Garage and pedestrian changes are original
planner variants, not depictions of installed or permit-approved work.
"""
import bpy,sys,pathlib,hashlib
from mathutils import Vector
p=pathlib.Path
FT=.3048
detail_root, revised_root, dest = (p(a) for a in sys.argv[sys.argv.index('--')+1:])
dest.mkdir(parents=True,exist_ok=True)
revised=dict(zip(['br01','fr01','fr02'],['Lockwood_Gables','Conar_Corner_House','Hardeman_Revival']))
# dims, face, wall RGB, trim RGB, roof RGB.
annexes={
 'br01':((52,44,26,26),'right',(.63,.56,.45),(.67,.60,.49),(.045,.052,.062)),
 'br02':((-42,43,24,28),'right',(.66,.61,.54),(.72,.68,.60),(.049,.051,.055)),
 'fr01':((17,45,24,24),'back',(.64,.63,.55),(.78,.77,.68),(.047,.049,.052)),
 'fr02':((3.5,42,24,24),'back',(.62,.62,.58),(.73,.72,.69),(.055,.062,.069)),
 'ga01':((4,42,24,24),'right',(.40,.24,.17),(.62,.48,.37),(.044,.048,.050)),
}
def bmat(name,rgb,rough=.68):
 m=bpy.data.materials.new(name)
 m.diffuse_color=(*rgb,1)
 m.use_nodes=True
 n=m.node_tree.nodes.get('Principled BSDF')
 n.inputs['Base Color'].default_value=(*rgb,1)
 n.inputs['Roughness'].default_value=rough
 return m
def mesh(name,vs,faces,mat):
 m=bpy.data.meshes.new(name)
 m.from_pydata([[n*FT for n in v] for v in vs],[],faces)
 m.update()
 o=bpy.data.objects.new(name,m); bpy.context.collection.objects.link(o)
 if mat:o.data.materials.append(mat)
 return o
def box(name,x,y,z,X,Y,Z,mat):
 vs=[(a,b,c) for c in (z,Z) for a,b in [(x,y),(X,y),(X,Y),(x,Y)]]
 return mesh(name,vs,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)
def sectional(rectangle,face,center,width,paint,trim,top=7.55,threshold=.13):
 x,y,w,d=rectangle
 for i in range(4):
  lo=threshold+i*(top-threshold)/4
  hi=threshold+(i+1)*(top-threshold)/4-.035
  if face=='right':box('Framed overhead door panel',x+w-.085,center-width/2,lo,x+w+.015,center+width/2,hi,paint)
  else:box('Framed overhead door panel',center-width/2,y+d-.085,lo,center+width/2,y+d+.015,hi,paint)
 if face=='right':
  box('Stone garage head',x+w-.08,center-width/2-.20,top,x+w+.06,center+width/2+.20,top+.24,trim)
 else:
  box('Stone garage head',center-width/2-.20,y+d-.08,top,center+width/2+.20,y+d+.06,top+.24,trim)
def annex(spec):
 dims,face,wr,tr,rr=spec
 x,y,w,d=dims
 wall=bmat('Garage masonry',wr)
 trim=bmat('Garage frame and fascia',tr)
 roof=bmat('Accessory roof shingles',rr)
 slate=bmat('Recessed garage sectional',tuple(n*.65 for n in tr),.45)
 z=.13
 box('Garage slab',x,y,-.10,x+w,y+d,z,wall)
 box('Garage left wall',x,y,z,x+.35,y+d,9.5,wall)
 box('Garage front wall',x,y,z,x+w,y+.35,9.5,wall)
 if face=='right':
  center=y+d/2; width=16
  box('Garage right wall return',x+w-.35,y,z,x+w,center-width/2,9.5,wall)
  box('Garage right wall return',x+w-.35,center+width/2,z,x+w,y+d,9.5,wall)
  box('Garage wall above door',x+w-.35,center-width/2,7.55,x+w,center+width/2,9.5,wall)
  box('Garage rear wall',x,y+d-.35,z,x+w,y+d,9.5,wall)
 else:
  center=x+w/2; width=16
  box('Garage right wall',x+w-.35,y,z,x+w,y+d,9.5,wall)
  box('Garage rear wall return',x,y+d-.35,z,center-width/2,y+d,9.5,wall)
  box('Garage rear wall return',center+width/2,y+d-.35,z,x+w,y+d,9.5,wall)
  box('Garage wall above door',center-width/2,y+d-.35,7.55,center+width/2,y+d,9.5,wall)
 sectional(dims,face,center,width,slate,trim)
 X=x+w; Y=y+d; mid=x+w/2; eave=9.48; peak=eave+w*.16
 mesh('Accessory masonry gable',[(x,y,eave),(X,y,eave),(mid,y,peak),(x,Y,eave),(X,Y,eave),(mid,Y,peak)],[(2,1,0),(3,4,5)],wall).data.materials[0].use_backface_culling=False
 for a,b,za,zb in ((x-.65,mid,eave,peak),(mid,X+.65,peak,eave)):
  mesh('Accessory shingle gable',[(a,y-.65,za),(b,y-.65,zb),(b,Y+.65,zb),(a,Y+.65,za)],[(0,1,2,3)],roof).data.materials[0].use_backface_culling=False
 for a in [x-.65,X+.58]:
  box('Eave fascia',a,y-.65,9.29,a+.07,Y+.65,9.51,trim)
def cut(o,cutter):
 if not o:return
 m=o.modifiers.new('Door reveal', 'BOOLEAN');m.operation='DIFFERENCE';m.solver='EXACT';m.object=cutter
 bpy.context.view_layer.objects.active=o
 bpy.ops.object.modifier_apply(modifier=m.name)
def belmont():
 bronze=bmat('Entry dark bronze',(.045,.042,.032),.5)
 pale=bmat('Entry oak',(.37,.21,.105),.55)
 gray=bmat('Recessed sill',(.24,.23,.22))
 cutter=box('temporary pedestrian reveal',1.03,1.2,.38,4.88,3.68,8.05,None)
 for name in ['Garage left wall','Dark masonry base','Base masonry horizontal line']:
  cut(bpy.data.objects.get(name),cutter)
 bpy.data.objects.remove(cutter,do_unlink=True)
 box('Separate recessed entry leaf',1.18,3.52,.43,4.72,3.60,7.86,pale)
 for a in (1.035,4.73):box('Bronze entry jamb',a,1.40,.4,a+.14,3.57,8.04,bronze)
 box('Bronze entry head',1.03,1.4,7.84,4.88,3.57,8.04,bronze)
 box('Recessed entry stoop',1.04,.17,0,4.87,3.64,.40,gray)
 box('Bronze lever',4.05,3.43,3.51,4.43,3.53,3.57,bronze)
def warwick():
 wall=bpy.data.objects.get('Projecting garage wing masonry.002')
 assert wall is not None
 cutter=box('temporary rear garage reveal',42.05,15.95,.59,58.35,16.92,8.4,None)
 cut(wall,cutter);bpy.data.objects.remove(cutter,do_unlink=True)
 paint=bmat('Rear-bay sectional',(.11,.087,.057),.46)
 stone=bmat('Rear-bay limestone trim',(.55,.47,.34),.74)
 sectional((37.2,-9.6,26,26.31),'back',50.2,16.24,paint,stone,8.36,.60)
 box('Limestone garage jamb',41.95,16.67,.60,42.12,16.78,8.58,stone)
 box('Limestone garage jamb',58.28,16.67,.60,58.45,16.78,8.58,stone)
for slug in ['br01','br02','fr01','fr02','ga01','gh01','gh02']:
 bpy.ops.wm.read_factory_settings(use_empty=True)
 src=revised_root/revised[slug]/'Exterior_Model.glb' if slug in revised else detail_root/slug/'building.glb'
 bpy.ops.import_scene.gltf(filepath=str(src))
 print('SOURCE',slug,hashlib.sha256(src.read_bytes()).hexdigest(),flush=True)
 if slug in annexes:annex(annexes[slug])
 if slug=='gh02':belmont()
 if slug=='gh01':warwick()
 groups={}
 for o in list(bpy.context.scene.objects):
  if o.type!='MESH':continue
  if len(o.data.polygons)>6000 and 'physical' in o.name.lower():
   bpy.data.objects.remove(o,do_unlink=True);continue
  groups.setdefault(tuple(m.name for m in o.data.materials if m),[]).append(o)
 for obs in groups.values():
  bpy.ops.object.select_all(action='DESELECT')
  for o in obs:o.select_set(True)
  bpy.context.view_layer.objects.active=obs[0]
  if len(obs)>1:bpy.ops.object.join()
 pts=[o.matrix_world@Vector(q) for o in bpy.context.scene.objects if o.type=='MESH' for q in o.bound_box]
 print('BOUNDS',slug, [[round(f(q[i] for q in pts)/FT,3) for i in range(3)] for f in (min,max)],flush=True)
 bpy.ops.export_scene.gltf(filepath=str(dest/(slug+'-v1.glb')),export_format='GLB',export_texcoords=True,export_normals=True)
