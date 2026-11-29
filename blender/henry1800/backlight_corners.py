"""
Squares off the Henry 1800's rear window's upper corners in henry1800.blend, where the visor's ends left notches
(glass stepping out past the window's sides and up past its top edge), and saves the file. Run once, after
roof_edge.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/backlight_corners.py

The faces round each corner are cut along the window's side (convert.BACKLIGHT_SIDE) and along its top edge (a plane
square to the window through the edge's median, measured in the middle of the window), and painted glass inside both,
the rest paint.
"""

import bmesh
import bpy
import numpy as np

SIDE = (0.5, 0.835)  # the window's sides: |x| + k y < d (convert.BACKLIGHT_SIDE)


def corner(c):
    return 0.3 < abs(c[0]) < 0.56 and c[1] > 0.74 and -1.2 < c[2] < -1.0


me = bpy.data.objects['body'].data
mats = [m.name for m in me.materials]
paint, glass = mats.index('paint'), mats.index('glass')
bm = bmesh.new()
bm.from_mesh(me)
car = lambda p: np.array((p.x, p.z, -p.y))  # noqa: E731
# Up the window, as (y, z), from its glass; the top edge's position along it, from the middle of the window.
g = np.array([car(v.co) for v in bm.verts if abs(v.co.x) < 0.4 and -1.45 < -v.co.y < -1.25
              and all(f.material_index == glass for f in v.link_faces)])
up = np.array((np.polyfit(g[:, 2], g[:, 1], 1)[0], 1.0))
up /= np.linalg.norm(up)
top = [car(v.co) for e in bm.edges if {f.material_index for f in e.link_faces} == {paint, glass} for v in e.verts
       if abs(v.co.x) < 0.3 and v.co.z > 0.8 and -1.2 < -v.co.y < -1.0]
at = float(np.median([up @ c[1:] for c in top]))
print(f'rear window corners: top edge from {len(top)} vertices')


def zone(f):
    return corner(car(f.calc_center_median())) and f.material_index in (paint, glass)


planes = [((0, -up[1] * at, up[0] * at), (0.0, -up[1], up[0]))]
for s in (1, -1):  # s x + k y = d, in Blender coordinates (X = x, Z = y)
    n = np.array((s, 0.0, SIDE[0]))
    planes.append((tuple(n * SIDE[1] / (n @ n)), tuple(n)))
for co, no in planes:
    faces = [f for f in bm.faces if zone(f)]
    bmesh.ops.bisect_plane(bm, geom=faces + list({e for f in faces for e in f.edges}) +
                           list({v for f in faces for v in f.verts}), plane_co=co, plane_no=no, dist=1e-5)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
moved = 0
for f in bm.faces:
    if not zone(f):
        continue
    c = car(f.calc_center_median())
    side = glass if up @ c[1:] < at and abs(c[0]) + SIDE[0] * c[1] < SIDE[1] else paint
    moved += f.material_index != side
    f.material_index = side
print(f'rear window corners: {moved} faces recoloured')
bm.to_mesh(me)
bm.free()
me.update()
me.set_sharp_from_angle(angle=0.7)
bpy.ops.wm.save_mainfile()
