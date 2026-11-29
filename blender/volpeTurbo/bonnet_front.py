"""
Irons the lumps out of the front of the Volpe 2.0 Turbo 16V's bonnet (from the middle forward to its nose over the
grille and the headlamps, out to the wings' fronts) in volpeTurbo.blend, which the AI-generated mesh left, and saves
the file. Run once, after bonnet.py; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/bonnet_front.py

bonnet.py stopped short of the nose and the sides. Here the height is fitted with surface.py as a smooth surface of
width (even powers: it is symmetric) and length, with a piecewise linear profile along the length that keeps the
nose's roll down; it overlaps bonnet.py's zone so the two meet smoothly. The lamps and the grille stay put.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (1.3, 1.76)  # from the bonnet's middle to its nose
HALF = 0.66  # out to the wings' fronts, before they turn down beside the lamps
ALONG = np.arange(1.28, 1.7801, 0.05)  # the profile's corners along the length


def terms(x, z):
    t = [x ** i * z ** j for i in (2, 4, 6) for j in range(3)]
    step = ALONG[1] - ALONG[0]
    for h in ALONG:
        hat = np.clip(1 - np.abs(z - h) / step, 0, 1)
        t += [hat, hat * x * x]
    return np.stack(t, 1)


smooth(['body'], lambda c: Z[0] < c[2] < Z[1] and abs(c[0]) < HALF and c[1] > 0.17, terms, axis=1, square=0.6,
       move=0.3, limit=0.03, fade=0.04, label='bonnet front')
bpy.ops.wm.save_mainfile()
