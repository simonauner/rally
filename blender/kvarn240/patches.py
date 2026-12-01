"""
Replaces the skins of the Kvarn 240's four doors with patches of few polygons bent to fit the car's high-resolution
source, and saves the file. Run once, after glass.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/patches.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead. See blender/patch.py for the
method.

A door's skin lies between its shut lines, read off blender/seam_map.py's maps of the source, from the sill up to
where the side rolls in under the windows: the ledge the glass stands on stays. The door handle is a black tray.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# Seen from the side, car (z, y): the doors' lower and upper edges and their shut lines from the top down.
SILL, TOP = -0.258, 0.335
FRONT_EDGE = [(0.516, 0.295), (0.516, 0.18), (0.51, 0.02), (0.494, -0.16), (0.477, SILL)]
B_LINE = [(-0.393, TOP), (-0.38, 0.22), (-0.37, 0.16), (-0.374, 0.02), (-0.39, -0.16), (-0.396, SILL)]
REAR_EDGE = [(-1.18, TOP), (-1.2, 0.28), (-1.206, 0.18), (-1.204, 0.1), (-1.186, 0.04), (-1.14, -0.02),
             (-1.1, -0.09), (-1.06, -0.16), (-1.034, SILL)]
# The front door's top drops to its front edge: at the A-pillar's foot the side rolls in lower down.
FRONT_TOP = [(0.516, 0.295), (0.47, 0.318), (0.4, 0.33), (0.3, TOP)]


def door(front, back, top=()):
    """A door skin's four sides: along the sill to the front, up its front edge, back along the top and down."""
    return [[back[-1], front[-1]], front[::-1], [front[0], *top[1:], back[0]], back]


def handle(z0, z1, y0, y1, r=0.01):
    return [(z0 + r, y0), (z1 - r, y0), (z1, y0 + r), (z1, y1 - r), (z1 - r, y1), (z0 + r, y1), (z0, y1 - r),
            (z0, y0 + r)]


source = load(args[0])
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'front door {tag}', f'body_door_front_{tag}', 'paint', 'side', door(FRONT_EDGE, B_LINE, FRONT_TOP),
        side=side, detail=0.015, recesses=[(handle(-0.326, -0.182, 0.232, 0.284), 0, 'black')], limit=500)
    fit(source, f'rear door {tag}', f'body_door_rear_{tag}', 'paint', 'side', door(B_LINE, REAR_EDGE), side=side,
        detail=0.015, recesses=[(handle(-1.14, -1.002, 0.236, 0.288), 0, 'black')], limit=500)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
