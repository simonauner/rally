"""
Redraws the Kvarn 240's windscreen and rear screen along their outlines, and saves the file. Run once, before
blender/reduce.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/screens.py

convert.py coloured them by straight zones, so the windscreen stopped a strip of paint above its curved base with a
straight top over the roof's curved front edge, and the rear screen stopped short of its frame at the sides and the rear. Seen
from above, (x, z): the windscreen runs from its base to the roof's edge; the rear screen fills its frame.
"""

import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, rounded_rect, to_car  # noqa: E402

SCREEN_SIDE = (0.31, 0.84)  # convert.py's A-pillars: |x| + k y < d, narrowing upwards


def base(x):
    """The windscreen's base, the crease above the cowl, read off a top render."""
    return 0.649 - 0.18 * (x / 0.66) ** 2


def roof_edge(x):
    """The roof's front edge, curved forward in the middle."""
    return 0.20 - 0.08 * (x / 0.61) ** 2


# The windscreen from its base up to the roof's edge; its sides are the A-pillars' (SCREEN_SIDE).
XS = [0.8 * i / 8 for i in range(-8, 9)]
WINDSCREEN = [(x, base(x)) for x in XS] + [(x, roof_edge(x)) for x in XS[::-1]]
REAR = rounded_rect(-0.64, 0.64, -1.77, -1.26, 0.03)


def front(f, c):
    return f.normal.z > 0.3 and abs(f.normal.x) < 0.4 and c.y > 0.25 and 0.0 < c.z < 0.8  # Blender Z is the car's y


def rear(f, c):
    return f.normal.z > 0.2 and abs(f.normal.x) < 0.35 and c.y > 0.35 and -1.9 < c.z < -1.1  # not the C-pillars


body = bpy.data.objects['body']
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)
cut(bm, WINDSCREEN, 'top', front)
cut(bm, REAR, 'top', rear)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
counts = {}
for f in bm.faces:
    c = to_car(f.calc_center_median())
    # Inside the windscreen every face between the A-pillars is glass, whichever way it faces: the corners are folded.
    in_screen = lambda f, c: c.y > 0.25 and abs(c.x) + SCREEN_SIDE[0] * c.y < SCREEN_SIDE[1]  # noqa: E731
    for test, poly in ((in_screen, WINDSCREEN), (rear, REAR)):
        if test(f, c):
            mat = 'glass' if inside(poly, (c.x, c.z)) else 'paint' if slots[f.material_index] == 'glass' else None
            if mat:
                f.material_index = slots.index(mat)
                counts[mat] = counts.get(mat, 0) + 1
bm.to_mesh(body.data)
bm.free()
print(f'body: {counts}')
bpy.ops.wm.save_mainfile()
