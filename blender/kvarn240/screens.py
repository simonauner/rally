"""
Redraws the Kvarn 240's windscreen and rear screen along their outlines, and saves the file. Run once, before
blender/reduce.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/screens.py

Then run blender/kvarn240/cowl.py.

convert.py coloured them by straight zones, so the windscreen stopped a strip of paint above its curved base with a
straight top over the roof's curved front edge, and the rear screen stopped short of its frame at the sides and the rear. Seen
from above, (x, z): the windscreen runs from its base to its top, both projected onto the mesh from lines drawn on a
close-up render; the rear screen fills its frame.
"""

import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, rounded_rect, to_car  # noqa: E402

SCREEN_SIDE = (0.31, 0.84)  # convert.py's A-pillars: |x| + k y < d, narrowing upwards


# The windscreen's base and top as (|x|, z), projected onto the mesh from the lines drawn on a close-up render.
BASE = [(0.0, 0.655), (0.2, 0.652), (0.38, 0.635), (0.5, 0.587), (0.6, 0.553), (0.68, 0.506), (0.8, 0.42)]
TOP = [(0.0, 0.244), (0.12, 0.242), (0.33, 0.224), (0.58, 0.165), (0.8, 0.1)]


def along(table, x):
    """The table's z at |x|, linearly between its points."""
    x = abs(x)
    for (x0, z0), (x1, z1) in zip(table, table[1:]):
        if x <= x1:
            return z0 + (z1 - z0) * (x - x0) / (x1 - x0)
    return table[-1][1]


# The windscreen from its base up to its top; its sides are the A-pillars' (SCREEN_SIDE).
XS = [0.8 * i / 8 for i in range(-8, 9)]
WINDSCREEN = [(x, along(BASE, x)) for x in XS] + [(x, along(TOP, x)) for x in XS[::-1]]
REAR = rounded_rect(-0.64, 0.64, -1.77, -1.26, 0.03)


def front(f, c):
    """Between the A-pillars, whichever way the face faces: the base's corners are folded."""
    return c.y > 0.25 and 0.0 < c.z < 0.8 and abs(c.x) + SCREEN_SIDE[0] * c.y < SCREEN_SIDE[1]


def rear(f, c):
    return f.normal.z > 0.2 and abs(f.normal.x) < 0.35 and c.y > 0.35 and -1.9 < c.z < -1.1  # not the C-pillars


body = bpy.data.objects['body']
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)
cut(bm, WINDSCREEN, 'top', front, slack=0.001)
cut(bm, REAR, 'top', rear, slack=0.001)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
counts = {}
for f in bm.faces:
    c = to_car(f.calc_center_median())
    for test, poly in ((front, WINDSCREEN), (rear, REAR)):
        if test(f, c):
            mat = 'glass' if inside(poly, (c.x, c.z)) else 'paint' if slots[f.material_index] == 'glass' else None
            if mat:
                f.material_index = slots.index(mat)
                counts[mat] = counts.get(mat, 0) + 1
bm.to_mesh(body.data)
bm.free()
print(f'body: {counts}')
bpy.ops.wm.save_mainfile()
