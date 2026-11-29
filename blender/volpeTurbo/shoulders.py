"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's front shoulders (the rounding where each front wing's top turns
down into its side, from the cowl to before the headlamp) in volpeTurbo.blend, which the AI-generated mesh left, and
saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/shoulders.py

A rounding can't be fitted along one axis, so surface.py fits it in a frame turned 45 degrees about the length: the
value is the distance out along the diagonal, fitted against the position across the rounding (a piecewise linear
profile, so the rounding keeps its radius) and the length. The bonnet's edge, which stands above the wing's top, is
left out, and so is the wheel arch.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (0.75, 1.6)  # from the cowl to before the headlamp
ARCH = (1.066, -0.219, 0.42)  # the front axle (z, y) and a radius outside the arch's lip
ACROSS = np.arange(-0.52, -0.1999, 0.04)  # the profile's corners across the rounding (the frame's first axis)
R = 2 ** -0.5


def terms(u, z):
    t = [u * z ** j for j in range(4)]
    step = ACROSS[1] - ACROSS[0]
    for h in ACROSS:
        hat = np.clip(1 - np.abs(u - h) / step, 0, 1)
        t += [hat, hat * z]
    return np.stack(t, 1)


def inside(c, sign):
    return (Z[0] < c[2] < Z[1] and c[0] * sign > 0.62 and 0.12 < c[1] < 0.33
            and np.hypot(c[2] - ARCH[0], c[1] - ARCH[1]) > ARCH[2])


for side, sign in (('L', 1), ('R', -1)):
    # Rows: across the rounding (in and up), out along the diagonal (out and up), along the car.
    frame = [(-sign * R, R, 0), (sign * R, R, 0), (0, 0, 1)]
    smooth(['body', 'body_door_front_' + side], lambda c: inside(c, sign), terms, axis=1, frame=frame, square=0.3,
           limit=0.02, label=f'shoulder {side}')
bpy.ops.wm.save_mainfile()
