"""Hidden-surface orthographic elevations of the geometry exported to IFC/GLB."""
import json
from array import array
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def make_elevations(scene,out,front_quarter_turns=0):
    vertices=[]
    polygons=[]
    shade=[]
    default=(.57,.55,.51)
    for ob in sorted(scene.objects,key=lambda o:o.name):
        if ob.type!='MESH':
            continue
        base=len(vertices)
        vertices.extend(ob.matrix_world@v.co for v in ob.data.vertices)
        ob.data.calc_loop_triangles()
        for tri in ob.data.loop_triangles:
            poly=ob.data.polygons[tri.polygon_index]
            mat=ob.data.materials[poly.material_index] if ob.data.materials else None
            color=tuple(mat.diffuse_color)[:3] if mat else default
            # Use a neutral technical fill for glazing, not a lighting simulation.
            shade.append((.18,.31,.42) if mat and mat.name=='glass' else color)
            polygons.append(tuple(base+i for i in tri.vertices))
    tree=BVHTree.FromPolygons(vertices,polygons,all_triangles=True)
    top=max(p.z for p in vertices)+.75
    bottom=min(p.z for p in vertices)-.55
    paper=(.94,.952,.961,1.)
    views={}
    compass=[((0,-1,0),(1,0,0)),((1,0,0),(0,1,0)),
             ((0,1,0),(-1,0,0)),((-1,0,0),(0,-1,0))]
    for view,name in enumerate(('front','right','rear','left')):
        eye,across=map(Vector,compass[(view+front_quarter_turns)%4])
        width=640
        near=max(p.dot(eye) for p in vertices)+1.
        lo=min(p.dot(across) for p in vertices)-.55
        hi=max(p.dot(across) for p in vertices)+.55
        step=(hi-lo)/width
        height=round((top-bottom)/step)
        pixels=array('f',paper)*(width*height)
        N=len(shade)
        labels=[-1]*(width*height)
        for y in range(height):
            z=bottom+(y+.5)*step
            origin=eye*near+Vector((0,0,z))+across*(lo+.5*step)
            offset=across*step
            for x in range(width):
                _,normal,idx,_=tree.ray_cast(origin,-eye)
                origin+=offset
                if idx is None or idx>=N:
                    continue
                tone=.90+normal.z*.07
                pos=y*width+x
                labels[pos]=idx
                for ch,c in enumerate(shade[idx]):
                    pixels[4*pos+ch]=min(1.,max(.025,c*tone+.04))
        for i,label in enumerate(labels):
            if label<0:
                continue
            x=i%width
            candidates=(([i-1] if x else [])+([i+1] if x+1<width else [])
                        +([i-width] if i>=width else [])+([i+width] if i+width<len(labels) else []))
            if any(labels[k]<0 for k in candidates):
                for ch in range(3):
                    pixels[4*i+ch]*=.67
        path=out/(name+'-model-elevation.png')
        im=bpy.data.images.new(name,width,height,alpha=False)
        im.pixels.foreach_set(pixels)
        im.filepath_raw=str(path)
        im.file_format='PNG'
        im.save()
        bpy.data.images.remove(im)
        views[name]={'file':path.name,'widthPx':width,'heightPx':height,
                     'feetPerPixel':step/.3048,'cameraDirection':list(-eye)}
    (out/'elevation-views.json').write_text(json.dumps(views,indent=2)+'\n')
