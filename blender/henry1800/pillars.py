"""
Paints the Henry 1800's A- and B-pillars along their outlines, and saves the file. Run once, before
blender/reduce.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/pillars.py

The AI-generated mesh left the pillars as thin, crumpled strips with glass on both sides, so they looked broken.
Each pillar is a band between two lines drawn on a side render and projected onto the mesh, (z, y) from the belt
up to the roof; the sideways faces of the body and the doors are cut along the bands and painted inside them.
"""

import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402

A_FRONT = [(0.56, 0.44), (0.335, 0.66), (0.128, 0.838), (0.11, 0.87)]
A_REAR = [(0.435, 0.44), (0.239, 0.659), (0.059, 0.807), (0.02, 0.87)]
B_FRONT = [(-0.474, 0.44), (-0.503, 0.626), (-0.534, 0.806), (-0.545, 0.87)]
B_REAR = [(-0.525, 0.44), (-0.555, 0.625), (-0.587, 0.796), (-0.6, 0.87)]
BANDS = [A_FRONT + A_REAR[::-1], B_FRONT + B_REAR[::-1]]
SIDE_X, SIDE_N, BELT = 0.4, 0.3, 0.43


for name in ('body', 'body_door_L', 'body_door_R'):
    obj = bpy.data.objects[name]
    assert obj.matrix_world.is_identity, name
    slots = [m.name for m in obj.data.materials]
    if 'paint' not in slots:
        continue
    bm = bmesh.new()
    bm.from_mesh(obj.data)

    def pick(f, c):
        return abs(c.x) > SIDE_X and abs(f.normal.x) > SIDE_N and c.y > BELT

    for band in BANDS:
        cut(bm, band, 'side', pick, slack=0.001)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    n = 0
    for f in bm.faces:
        c = to_car(f.calc_center_median())
        if pick(f, c) and any(inside(band, (c.z, c.y)) for band in BANDS) and slots[f.material_index] != 'paint':
            f.material_index = slots.index('paint')
            n += 1
    bm.to_mesh(obj.data)
    bm.free()
    print(f'{name}: {n} faces painted')
bpy.ops.wm.save_mainfile()
