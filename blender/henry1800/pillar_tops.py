"""
Heals the Henry 1800's A-pillar tops, where the AI-generated mesh is folded into flaps that stick out as spikes
round the junction of the pillar, the roof's edge and the side window's front corner, and saves the file. Run once,
after doors.py and pillars.py and before taillights.py and blender/reduce.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/pillar_tops.py

No surface fits the junction of three faces, and Taubin's method keeps the flaps (its growing step pushes them back
out), so the zone is smoothed with plain Laplacian steps, faded in from its edges, across the body and the doors.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import taubin  # noqa: E402


def zone(c):
    """The junction at the roof's edge, and down the side window's front corner."""
    return -0.06 < c[2] < 0.16 and abs(c[0]) > 0.42 and (c[1] > 0.76 or (c[1] > 0.6 and -0.02 < c[2] < 0.12))


taubin(['body', 'body_door_L', 'body_door_R'], zone, rounds=20, fade=0.02, colours=('paint', 'glass'), steps=(0.5,),
       label='A-pillar tops')
bpy.ops.wm.save_mainfile()
