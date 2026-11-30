"""
Irons the lumps out of the Sora 2.0 Turbo's shoulders (the rounding where each side turns in towards the bonnet, the
window's bottom edge and the rear screen, from the front wing back to the rear quarter) in soraTurbo.blend, which the
AI-generated mesh left, and saves the file. Run once, after sides.py; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/shoulders.py

As blender/volpeTurbo/shoulders.py does: surface.py fits the rounding in a frame turned 45 degrees about the length,
the distance out along the diagonal against the position across the rounding (a piecewise linear profile) and the
length. The rounding changes along the car (into the bonnet in front, under the window on the door, up the C-pillar
behind), so the wing, the door and the rear quarter are fitted each on its own. The glass stays put.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

SECTIONS = {'wing': (0.66, 1.5, 0.47), 'door': (-0.70, 0.66, 0.47), 'quarter': (-1.95, -0.70, 0.40)}  # z, and top y
BOTTOM = 0.26  # the sides' top (sides.py); the top is the window's bottom edge, lower behind on the C-pillar
ACROSS = np.arange(-0.52, -0.0799, 0.04)  # the profile's corners across the rounding (the frame's first axis)
R = 2 ** -0.5


def terms(u, z):
    t = [u * z ** j for j in range(3)]
    step = ACROSS[1] - ACROSS[0]
    for h in ACROSS:
        hat = np.clip(1 - np.abs(u - h) / step, 0, 1)
        t += [hat, hat * z, hat * z * z]
    return np.stack(t, 1)


for side, sign in (('L', 1), ('R', -1)):
    # Rows: across the rounding (in and up), out along the diagonal (out and up), along the car.
    frame = [(-sign * R, R, 0), (sign * R, R, 0), (0, 0, 1)]
    for name, (z0, z1, top) in SECTIONS.items():
        smooth(['body', 'body_door_' + side],
               lambda c: z0 < c[2] < z1 and BOTTOM < c[1] < top and c[0] * sign > 0.6, terms, axis=1, frame=frame,
               square=0.3, move=0.2, limit=0.02, label=f'shoulder {name} {side}')
bpy.ops.wm.save_mainfile()
