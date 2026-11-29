"""
Straightens the foot of the Volpe 2.0 Turbo 16V's rear screen (the colour edge between the screen and the tailgate's
paint below it) in volpeTurbo.blend, which the conversion left zigzagging, and saves the file. Run once; the .blend
is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/screen_edge.py

The edge is cut straight with a plane square to the screen (its normal runs up the screen's slope, fitted to the
screen's glass), through the edge's median position along that slope; the tailgate's faces round it are cut along
the plane, and those up the screen from it are painted glass and those below it paint.
The screen's corners, where the edge turns up the pillars, are left alone.

The tailgate's panel was smoothed (tailgate.py) up to the old zigzag edge, which left a ridge under it; with the edge
straight, the panel's top is fitted again with surface.py, with a profile in height that keeps its rounding up into
the screen.
"""

import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

HALF = 0.56  # inside the screen's lower corners
BAND = (0.38, 0.54)  # the heights the faces are dealt out between

me = bpy.data.objects['body_bootlid'].data
mats = [m.name for m in me.materials]
paint, glass = mats.index('paint'), mats.index('glass')
bm = bmesh.new()
bm.from_mesh(me)
# The screen's slope: its glass's height against length (Blender X = x, Z = y, -Y = z).
screen = np.array([(v.co.z, -v.co.y) for v in bm.verts if abs(v.co.x) < HALF
                   and all(f.material_index == glass for f in v.link_faces)])
slope = np.polyfit(screen[:, 1], screen[:, 0], 1)[0]
up = np.array((slope, 1.0)) / np.hypot(slope, 1.0)  # up the screen, as (y, z)
# The foot's edge: vertices on edges between a glass face and a paint face, and their distance up the screen.
edge = {v for e in bm.edges if {f.material_index for f in e.link_faces} == {paint, glass} for v in e.verts
        if abs(v.co.x) < HALF and BAND[0] < v.co.z < BAND[1]}
along = np.array([up @ (v.co.z, -v.co.y) for v in edge])
at = float(np.median(along))
print(f'screen edge: {len(edge)} vertices, slope {slope:.2f}, spread {np.ptp(along) * 1000:.0f} mm along the screen')
normal = (0.0, -up[1], up[0])  # in Blender coordinates


def zone(f):
    p = f.calc_center_median()
    return abs(p.x) < HALF and BAND[0] < p.z < BAND[1] and f.material_index in (paint, glass)


faces = [f for f in bm.faces if zone(f)]
cut = bmesh.ops.bisect_plane(bm, geom=faces + list({e for f in faces for e in f.edges}) +
                             list({v for f in faces for v in f.verts}),
                             plane_co=(0, -up[1] * at, up[0] * at), plane_no=normal, dist=1e-5)
moved = 0
for f in bm.faces:
    if not zone(f):
        continue
    p = f.calc_center_median()
    side = glass if up @ (p.z, -p.y) > at else paint
    moved += f.material_index != side
    f.material_index = side
print(f'screen edge: {moved} faces recoloured')
bm.to_mesh(me)
bm.free()
me.update()

UP = np.arange(0.31, 0.5201, 0.03)  # the profile's corners up the panel


def terms(x, y):
    t = [x ** i for i in (2, 4)]
    step = UP[1] - UP[0]
    for h in UP:
        hat = np.clip(1 - np.abs(y - h) / step, 0, 1)
        t += [hat, hat * x * x]
    return np.stack(t, 1)


smooth(['body_bootlid'], lambda c: abs(c[0]) < HALF and 0.34 < c[1] < 0.52 and c[2] < -1.9, terms, axis=2, sign=-1,
       move=0.3, limit=0.02, fade=0.03, label='tailgate top')
bpy.ops.wm.save_mainfile()
