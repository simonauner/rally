"""
Redraws the Hoshi 2.0 4WD's doors along their outline, and saves the file. Run once, before blender/reduce.py; the
.blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/doors.py

convert.py cut the doors out as a box: from the shut line on the front wing to the B-post, from the sill up to the
roof's edge. DOOR is the door's outline seen from the side, (z, y): its front edge at the A-pillar's foot, its top
along the A-pillar's moulding and the roof's edge (the window frame is the door's), its bottom on the crease above
the sill.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import resplit  # noqa: E402

DOOR = [(0.45, -0.18), (0.45, 0.40), (0.275, 0.5175), (0.05, 0.645), (-0.175, 0.7275), (-0.55, 0.747), (-0.6, 0.75),
        (-0.6, -0.18)]
SIDE_X, SIDE_N = 0.3, 0.35  # a door face is this far out and faces sideways this much
BELT = 0.4  # below it the door's faces only need to face outwards: at its front it turns in towards the wing

body = bpy.data.objects['body']
for s, name in ((1, 'L'), (-1, 'R')):
    def pick(f, c, s=s):
        out = f.normal.x * s
        return c.x * s > SIDE_X and (out > SIDE_N or (c.y < BELT and out > 0))

    resplit(body, bpy.data.objects[f'body_door_{name}'], DOOR, 'side', pick, lambda c, s=s: c.x * s > SIDE_X)
bpy.ops.wm.save_mainfile()
