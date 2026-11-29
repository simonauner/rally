"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's front wings (from the front door forward to before the side turns
round the front corner, over the front wheel's box flare and up to below the wing's top edge) in volpeTurbo.blend,
which the AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/front_wings.py

As rear_wings.py does for the rear wings: the side's width is fitted with surface.py as a smooth surface of height
and length with a piecewise linear profile in height, which keeps the flare's top edge, and the flare round the
wheel arch. The arch's lip stays put. The front door is smoothed with the wing so their seam stays closed.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (0.5, 1.65)  # from inside the front door forward to before the front corner
Y = (-0.25, 0.3)  # from above the sill to below the wing's top edge
ARCH = (1.066, -0.219, 0.375, 0.25)  # the front axle (z, y), the arch's radius and how far its flare reaches
LIP = 0.025
PROFILE = np.arange(-0.05, 0.3001, 0.05)  # the heights of the cross-section's corners


def terms(y, z):
    t = [y ** i * z ** j for i in range(3) for j in range(6)]
    az, ay, r0, reach = ARCH
    flare = np.clip(1 - (np.hypot(z - az, y - ay) - r0) / reach, 0, 1) ** 2
    t += [flare, flare * y, flare * z]
    step = PROFILE[1] - PROFILE[0]
    for h in PROFILE:
        hat = np.clip(1 - np.abs(y - h) / step, 0, 1)
        t += [hat, hat * z, hat * z * z]
    return np.stack(t, 1)


def inside(c):
    return (Z[0] < c[2] < Z[1] and Y[0] < c[1] < Y[1] and abs(c[0]) > 0.6
            and np.hypot(c[2] - ARCH[0], c[1] - ARCH[1]) > ARCH[2] + LIP)


for side, sign in (('L', 1), ('R', -1)):
    smooth(['body', 'body_door_front_' + side], lambda c: inside(c) and c[0] * sign > 0, terms, axis=0, sign=sign,
           move=0.3, clamp=(0.6, 0.82), label=f'front wing {side}')
bpy.ops.wm.save_mainfile()
