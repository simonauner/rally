"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's rear wings (from the rear door back to where the side turns into the
tail, over the rear wheel's box flare and up to under the rear side window) in volpeTurbo.blend, which the
AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/rear_wings.py

The side's width is fitted with surface.py as a smooth surface of height and length. The box flare's top edge is
a sharp step in the side's cross-section, which a polynomial would smear, so the fit carries a piecewise linear
profile in height (the same all along the wing but for a change in depth along it), as the Kvarn 240's earlier sides.py did for
its waistline, plus the flare round the wheel arch. The arch's lip stays put. The rear door is smoothed with the wing
so their seam stays closed.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (-1.95, -1.2)  # from where the side turns into the tail forward into the rear door
Y = (-0.22, 0.42)  # from above the sill to below the rear side window, where the data thins out
ARCH = (-1.414, -0.219, 0.362, 0.3)  # the rear axle (z, y), the arch's radius and how far its flare reaches
LIP = 0.025
PROFILE = np.arange(0.0, 0.4501, 0.05)  # the heights of the cross-section's corners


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
    smooth(['body', 'body_door_rear_' + side], lambda c: inside(c) and c[0] * sign > 0, terms, axis=0, sign=sign,
           move=0.3, clamp=(0.68, 0.83), label=f'rear wing {side}')
bpy.ops.wm.save_mainfile()
