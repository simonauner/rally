"""
Redraws the Kvarn 240's windscreen and rear screen along their outlines, and saves the file. Run once, before
blender/reduce.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/screens.py

convert.py coloured them by straight zones, so the windscreen stopped a strip of paint above its curved base and the
rear screen short of its frame at the sides and the rear. Seen from above, (x, z): the windscreen from its base, read
off a top render, to the roof; the rear screen fills its frame.
"""

import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, rounded_rect, to_car  # noqa: E402

BASE = [(x, 0.649 - 0.18 * (x / 0.66) ** 2) for x in (0.66 * i / 4 for i in range(-4, 5))]
WINDSCREEN = BASE + [(0.605, 0.14), (-0.605, 0.14)]
REAR = rounded_rect(-0.62, 0.62, -1.77, -1.26, 0.06)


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
    # Inside the windscreen any face not facing sideways is glass: the base's folds face forwards.
    for test, poly in ((lambda f, c: abs(f.normal.x) < 0.4 and c.y > 0.25 and 0.0 < c.z < 0.8, WINDSCREEN), (rear, REAR)):
        if test(f, c):
            mat = 'glass' if inside(poly, (c.x, c.z)) else 'paint' if slots[f.material_index] == 'glass' else None
            if mat:
                f.material_index = slots.index(mat)
                counts[mat] = counts.get(mat, 0) + 1
bm.to_mesh(body.data)
bm.free()
print(f'body: {counts}')
bpy.ops.wm.save_mainfile()
