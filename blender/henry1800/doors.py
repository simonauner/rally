"""
Redraws the Henry 1800's doors along their outline, and saves the file. Run once, before pillars.py,
pillar_tops.py and blender/reduce.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/doors.py

convert.py cut the doors out as a box up to the roof's edge, so each door took shards of the A-pillar and the
roof, and where they met the body's shards the seam was torn into spikes. DOOR is the door's outline seen from the
side, (z, y): its shut lines below the belt, its top along the A-pillar's rear edge (drawn on a side render and
projected onto the mesh, as in pillars.py) and the roof's edge. The door is merged back into the body, welded, and
dealt out again along it, cut closely (1 mm slack) so the seam runs straight through the crumpled pillar.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import resplit  # noqa: E402

ROOF = 0.835
DOOR = [(0.615, -0.25), (0.615, 0.44), (0.435, 0.44), (0.239, 0.659), (0.059, 0.807), (0.025, ROOF), (-0.54, ROOF),
        (-0.54, -0.25)]
SIDE_X, SIDE_N, BELT = 0.45, 0.3, 0.44

body = bpy.data.objects['body']
for s, name in ((1, 'L'), (-1, 'R')):
    def pick(f, c, s=s):
        out = f.normal.x * s
        return c.x * s > SIDE_X and (out > SIDE_N or (c.y < BELT and out > 0))

    resplit(body, bpy.data.objects[f'body_door_{name}'], DOOR, 'side', pick, lambda c, s=s: c.x * s > SIDE_X - 0.05,
            slack=0.001)
bpy.ops.wm.save_mainfile()
