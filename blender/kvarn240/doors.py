"""
Redraws the Kvarn 240's doors along their outlines, and saves the file. Run once, before blender/reduce.py; the .blend
is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/doors.py

convert.py cut the doors out by their seams below the belt and their glass above it, so the window frames were the
body's and the rear door ran back over the quarter panel to the C-pillar. Seen from the side, (z, y): the front door
from its shut line up along the A-pillar's moulding and the roof's edge to the B-post; the rear door from the B-post
along the roof's edge and down the divider between its glass and the quarter light, then round the wheel arch.
"""

import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import outermost, resplit  # noqa: E402

SILL, ROOF, B_POST = -0.29, 0.745, -0.405
WHEEL, ARCH_R = (-1.404, -0.2545), 0.38  # the rear wheel's centre (z, y) and the door's edge round it


def arch(y0, y1, n=6):
    """The rear door's edge round the wheel arch, from height y0 down to y1."""
    a0, a1 = (math.asin((y - WHEEL[1]) / ARCH_R) for y in (y0, y1))
    return [(WHEEL[0] + ARCH_R * math.cos(a0 + (a1 - a0) * i / n), WHEEL[1] + ARCH_R * math.sin(a0 + (a1 - a0) * i / n))
            for i in range(n + 1)]


FRONT = [(0.47, SILL), (0.47, 0.37), (0.085, ROOF), (B_POST, ROOF), (B_POST, SILL)]
REAR = [(B_POST, SILL), (B_POST, ROOF), (-1.089, ROOF), (-1.185, 0.40), *arch(0.05, SILL)]
SIDE_X, SIDE_N, BELT = 0.5, 0.35, 0.38  # below the belt a door's faces only need to face outwards

body = bpy.data.objects['body']
for s, side in ((1, 'L'), (-1, 'R')):
    outside = outermost([body] + [bpy.data.objects[f'body_door_{pos}_{side}'] for pos in ('front', 'rear')])

    def pick(f, c, s=s, outside=outside):
        out = f.normal.x * s
        return c.x * s > SIDE_X and (out > SIDE_N or (c.y < BELT and out > 0)) and outside(f, c)

    for pos, poly in (('front', FRONT), ('rear', REAR)):
        resplit(body, bpy.data.objects[f'body_door_{pos}_{side}'], poly, 'side', pick, lambda c, s=s: c.x * s > SIDE_X)
bpy.ops.wm.save_mainfile()
