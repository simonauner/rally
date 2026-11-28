"""
Squares off the glass at the top of the A pillars in henryTurbo4x4.blend and saves the file. Safe to run again (it
only turns paint into glass); the .blend is the source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/a_pillar.py

At the top of the A pillar the side window's surface turns towards the roof, so its faces point less than
convert.py's 0.5 sideways and came out as paint inside the window: a step in its front edge. Faces there that lie
inside the window by convert.py's lines are glass if they point at least 0.35 sideways, the bound convert.py's
door test uses.

On the windscreen's side of the pillar, glass.py left a notch: it skipped every face pointing more than 0.5
sideways, where convert.py lets the side window go first only inside the side window. Faces that convert.py's own
rules make windscreen glass are glass.
"""

import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from glass import SCREEN_SIDE, screen, to_glb  # noqa: E402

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
    corner = screen_side = 0
    for p in body.data.polygons:
        if p.material_index != paint:
            continue
        c, n = to_glb(p.center), Vector((p.normal.x, p.normal.z, -p.normal.y))
        in_side_window = BELT < c[1] < SIDE_TOP and ahead(c, FRONT_GLASS) < 0
        if abs(n.x) >= SIDEWAYS and c[2] > CORNER_Z and in_side_window:
            p.material_index = glass
            corner += 1
        elif screen(c, n) and abs(c[0]) + SCREEN_SIDE[0] * c[1] < SCREEN_SIDE[1] and not (abs(n.x) > 0.5 and in_side_window):
            p.material_index = glass
            screen_side += 1
    print(f'{corner} side window and {screen_side} windscreen faces glazed')
    bpy.ops.wm.save_mainfile()


main()
