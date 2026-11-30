"""
Removes the Henry 1800's inner headlamps, and saves the file. Run once, before blender/reduce.py; the .blend is
the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/headlamps.py

The AI-generated mesh had four round headlamps, but the car has one per side, at the outer ends of the grille.
convert.py made both of a side into one unit; the inner lamp's faces (|x| < SPLIT) are deleted from it. The body
under them is already the grille's black but domed like a lamp, with the lamp's housing in layers behind it, so the
dome and the housing are deleted and the hole covered by a flat black disc on a plane fitted to the grille in a ring
round it.
"""

import os
import sys

import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import to_car  # noqa: E402

SPLIT = 0.42  # between convert.py's HEAD_INNER (|x| 0.325) and HEAD_OUTER (0.55)
INNER = (0.325, 0.12)  # convert.py's HEAD_INNER: (|x|, y) of its centre
DOME, RING = 0.085, (0.09, 0.13)  # radius of the dome, and of the ring the plane is fitted to
FRONT_Z = 1.6
N, LIFT = 24, 0.003  # the disc's segments, and how far it stands out of the plane

for side in ('L', 'R'):
    obj = bpy.data.objects[f'headlight_{side}']
    mw = obj.matrix_world
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    inner = [f for f in bm.faces if abs(to_car(mw @ f.calc_center_median()).x) < SPLIT]
    bmesh.ops.delete(bm, geom=inner, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    print(f'headlight_{side}: {len(inner)} faces of the inner lamp removed')

body = bpy.data.objects['body']
assert body.matrix_world.is_identity
black = [m.name for m in body.data.materials].index('black')
bm = bmesh.new()
bm.from_mesh(body.data)
for s in (1, -1):
    def r(c, s=s):
        return np.hypot(c.x - s * INNER[0], c.y - INNER[1])

    ring = np.array([tuple(c) for v in bm.verts if (c := to_car(v.co)).z > FRONT_Z and RING[0] < r(c) < RING[1]])
    a, bx, by = np.linalg.lstsq(np.c_[np.ones(len(ring)), ring[:, :2]], ring[:, 2], rcond=None)[0]
    dome = [f for f in bm.faces if (c := to_car(f.calc_center_median())).z > FRONT_Z and r(c) < DOME]
    bmesh.ops.delete(bm, geom=dome, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    rim = []
    for i in range(N):
        t = 2 * math.pi * i / N * s  # anticlockwise seen from the front on both sides, so the disc faces forward
        x, y = s * INNER[0] + RING[0] * math.cos(t), INNER[1] + RING[0] * math.sin(t)
        rim.append(bm.verts.new(Vector((x, -(a + bx * x + by * y + LIFT), y))))
    centre = bm.verts.new(Vector((s * INNER[0], -(a + bx * s * INNER[0] + by * INNER[1] + LIFT), INNER[1])))
    for i in range(N):
        f = bm.faces.new((centre, rim[i], rim[(i + 1) % N]))
        f.material_index = black
        f.smooth = False
    print(f'dome {"L" if s > 0 else "R"}: {len(dome)} faces deleted')
bm.normal_update()
bm.to_mesh(body.data)
bm.free()
bpy.ops.wm.save_mainfile()
