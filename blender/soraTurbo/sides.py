"""
Irons the dents and creases out of the Sora 2.0 Turbo's sides (the wings, the door and the rear quarter, from the front
bumper's corner back to the rear bumper's, from above the sill up to where the side rounds into the shoulder) in
soraTurbo.blend, which the AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/sides.py

As blender/volpeTurbo/front_wings.py does: the side's width is fitted with surface.py as a smooth surface of height
and length, with a flare round each wheel arch and a piecewise linear profile in height. The arches' lips stay put.
The door and the bumpers are smoothed with the body so their seams stay closed.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (-1.95, 1.55)  # from the rear bumper's corner to the front bumper's
Y = (-0.25, 0.32)  # from above the sill to below the shoulder
ARCHES = [(1.087, -0.175), (-1.447, -0.175)]  # the axles (z, y)
RADIUS, REACH, LIP = 0.35, 0.2, 0.03  # the arches' radius, how far their flare reaches, and the lip that stays
PROFILE = np.arange(-0.25, 0.3201, 0.06)  # the heights of the cross-section's corners


def terms(y, z):
    t = [y ** i * z ** j for i in range(3) for j in range(6)]
    for az, ay in ARCHES:
        flare = np.clip(1 - (np.hypot(z - az, y - ay) - RADIUS) / REACH, 0, 1) ** 2
        t += [flare, flare * y, flare * z]
    step = PROFILE[1] - PROFILE[0]
    for h in PROFILE:
        hat = np.clip(1 - np.abs(y - h) / step, 0, 1)
        t += [hat, hat * z, hat * z * z]
    return np.stack(t, 1)


def inside(c):
    return (Z[0] < c[2] < Z[1] and Y[0] < c[1] < Y[1] and abs(c[0]) > 0.6
            and all(np.hypot(c[2] - az, c[1] - ay) > RADIUS + LIP for az, ay in ARCHES))


for side, sign in (('L', 1), ('R', -1)):
    smooth(['body', 'body_door_' + side, 'body_bumper_front', 'body_bumper_rear'],
           lambda c: inside(c) and c[0] * sign > 0, terms, axis=0, sign=sign, move=0.3, clamp=(0.75, 0.95),
           label=f'side {side}')
bpy.ops.wm.save_mainfile()
