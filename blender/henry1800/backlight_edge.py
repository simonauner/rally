"""
Straightens the foot of the Henry 1800's rear window (the colour edge between the window's glass and the paint above
the boot lid) in henry1800.blend, which the conversion left zigzagging in teeth up to 5 cm high, and saves the file.
Run once; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/backlight_edge.py

The edge is cut straight with a plane square to the window (its normal runs up the window's slope, fitted to the
window's glass), through the edge's median position along that slope; the body's faces round it are cut along the
plane, and those up the window from it are painted glass and those below it paint, which leaves a strip of paint
between the window and the boot lid's seam. Out at the window's lower corners only glass below the plane is painted,
so the corners end square on it and the pillars keep their edge.
"""

import bmesh
import bpy
import numpy as np

HALF = 0.56  # inside the window's lower corners
CORNER = 0.6  # out to the pillars: glass below the line out here is painted too
BAND = (-1.66, -1.53)  # the lengths (car z) the faces are dealt out between

me = bpy.data.objects['body'].data
mats = [m.name for m in me.materials]
paint, glass = mats.index('paint'), mats.index('glass')
bm = bmesh.new()
bm.from_mesh(me)
# The window's slope: its glass's height against length (Blender X = x, Z = y, -Y = z).
window = np.array([(v.co.z, -v.co.y) for v in bm.verts if abs(v.co.x) < HALF and -v.co.y < -1.0
                   and all(f.material_index == glass for f in v.link_faces)])
slope = np.polyfit(window[:, 1], window[:, 0], 1)[0]
up = np.array((slope, 1.0)) / np.hypot(slope, 1.0)  # up the window (towards the front), as (y, z)
# The foot's edge: vertices on edges between a glass face and a paint face, and their distance up the window.
edge = {v for e in bm.edges if {f.material_index for f in e.link_faces} == {paint, glass} for v in e.verts
        if abs(v.co.x) < HALF and BAND[0] < -v.co.y < BAND[1]}
along = np.array([up @ (v.co.z, -v.co.y) for v in edge])
at = float(np.median(along))
print(f'window edge: {len(edge)} vertices, slope {slope:.2f}, spread {np.ptp(along) * 1000:.0f} mm along the window')
normal = (0.0, -up[1], up[0])  # in Blender coordinates


def zone(f):
    p = f.calc_center_median()
    return abs(p.x) < CORNER and BAND[0] < -p.y < BAND[1] and p.z > 0.4 and f.material_index in (paint, glass)


faces = [f for f in bm.faces if zone(f)]
bmesh.ops.bisect_plane(bm, geom=faces + list({e for f in faces for e in f.edges}) +
                       list({v for f in faces for v in f.verts}),
                       plane_co=(0, -up[1] * at, up[0] * at), plane_no=normal, dist=1e-5)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
moved = 0
for f in bm.faces:
    if not zone(f):
        continue
    p = f.calc_center_median()
    side = glass if up @ (p.z, -p.y) > at else paint
    if side == glass and abs(p.x) > HALF:  # the pillars' paint stays
        continue
    moved += f.material_index != side
    f.material_index = side
print(f'window edge: {moved} faces recoloured')
bm.to_mesh(me)
bm.free()
me.update()
me.set_sharp_from_angle(angle=0.7)
bpy.ops.wm.save_mainfile()
