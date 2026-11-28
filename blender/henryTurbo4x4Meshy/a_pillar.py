"""
Squares off the front side windows' top front corners in henryTurbo4x4.blend and saves the file. Run once; the
.blend is the source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/a_pillar.py

At the top of the A pillar the side window's surface turns towards the roof, so its faces point less than
convert.py's 0.5 sideways and came out as paint inside the window: a step in its front edge. Faces there that lie
inside the window by convert.py's lines are glass if they point at least 0.35 sideways, the bound convert.py's
door test uses.
"""

import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from glass import to_glb  # noqa: E402

# As in convert.py (on the GLB, car coordinates).
BELT, SIDE_TOP = 0.285, 0.665
FRONT_GLASS = ((0.25, 0.28), (-0.113, 0.66))
SIDEWAYS = 0.35
CORNER_Z = -0.4  # the corner lies ahead of this


def ahead(c, line):
    """How far the point is ahead of the line through two (z, y) points, along its normal."""
    (z0, y0), (z1, y1) = line
    n = Vector((y0 - y1, z1 - z0)).normalized()
    if n.x < 0:
        n = -n
    return (c[2] - z0) * n.x + (c[1] - y0) * n.y


def main():
    body = bpy.data.objects['body']
    names = [m.name for m in body.data.materials]
    glass, paint = names.index('glass'), names.index('paint')
    changed = 0
    for p in body.data.polygons:
        c = to_glb(p.center)
        if (p.material_index == paint and abs(p.normal.x) >= SIDEWAYS and c[2] > CORNER_Z
                and BELT < c[1] < SIDE_TOP and ahead(c, FRONT_GLASS) < 0):
            p.material_index = glass
            changed += 1
    print(f'{changed} faces glazed')
    bpy.ops.wm.save_mainfile()


main()
