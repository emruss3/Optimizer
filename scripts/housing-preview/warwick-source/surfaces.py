"""Metric UVs and scanned materials shared by the exported GLB and Cycles."""
from pathlib import Path
import bpy
ASSETS=Path(__file__).resolve().parent/'textures'
SCANS={
 'stone':('warwick-brick-match.jpg','brick_n.jpg',(1.19,1.06),.86,.86),
 'roof':('warwick-shingle-match.jpg','shingle_n.jpg',(2.2,2.2),.81,.83),
 'siding':('warwick-lap-natural.jpg','lap-cladding-normal.jpg',(1.15,1.12),.74,.73),
 'paver':('warwick-pavers-match.jpg','warwick-pavers-joint-normal.jpg',(1.55,1.55),.85,.62),
}
def image(name,raw=False):
 img=bpy.data.images.load(str(ASSETS/name),check_existing=True)
 if raw:img.colorspace_settings.name='Non-Color'
 return img
def setup(mat,key):
 mat.use_nodes=True
 s=mat.node_tree;nodes=s.nodes;L=s.links
 bs=nodes.get('Principled BSDF')
 color,normal,_,rough,strength=SCANS[key]
 albedo=nodes.new('ShaderNodeTexImage');albedo.image=image(color)
 relief=nodes.new('ShaderNodeTexImage');relief.image=image(normal,True)
 norm=nodes.new('ShaderNodeNormalMap');norm.inputs['Strength'].default_value=strength
 # Export the adjusted image directly; Blender GLB does not export
 # arbitrary shader graphs reliably for base color.
 L.new(albedo.outputs['Color'],bs.inputs['Base Color'])
 L.new(relief.outputs['Color'],norm.inputs['Color']);L.new(norm.outputs['Normal'],bs.inputs['Normal'])
 bs.inputs['Roughness'].default_value=rough
 if key=='paver':
  tex=nodes.new('ShaderNodeTexImage');tex.image=image('alley-pavers-roughness.jpg',True)
  L.new(tex.outputs['Color'],bs.inputs['Roughness'])
def uv_mesh(mesh,key):
 xs,ys=SCANS[key][2]
 uv=mesh.uv_layers.new(name='Scanned close-up / metres')
 for p in mesh.polygons:
  n=p.normal
  if abs(n.z)<.49:
   direction=0 if abs(n.y)>abs(n.x) else 1
   if direction==0:
    point=lambda x,y,z:(x,z)
   else:
    point=lambda x,y,z:(y,z)
  elif abs(n.x)>.1 and abs(n.x)>abs(n.y):
   cosz=(n.z*n.z+n.x*n.x)**.5
   point=lambda x,y,z:(y,(x*n.z-z*n.x)/cosz)
  elif abs(n.y)>.1:
   cosz=(n.z*n.z+n.y*n.y)**.5
   point=lambda x,y,z:(x,(y*n.z-z*n.y)/cosz)
  else:
   point=lambda x,y,z:(x,y)
  for k in p.loop_indices:
   v=mesh.vertices[mesh.loops[k].vertex_index].co
   u,w=point(*v);uv.data[k].uv=(u/xs,w/ys)
