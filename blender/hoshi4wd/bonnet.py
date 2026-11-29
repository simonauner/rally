"""
Irons the lumps out of the Hoshi 2.0 4WD's bonnet in hoshi4wd.blend, which the AI-generated mesh left, and saves the
file. Run once, after cowl.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/bonnet.py

The bonnet's height is fitted with blender/surface.py as a smooth surface of its width (even powers: it is symmetric)
and length, from the cowl to before it turns down over the lamps and grille. The black air vent stays as it is: its
faces are pinned and the paint round it fades in.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (0.6, 1.72)  # from the cowl to before the front edge
HALF = 0.6  # the shut lines along the wings are at 0.62
LOW = 0.2  # below this the faces are inside the car


def terms(x, z):
    return np.stack([x ** i * z ** j for i in (0, 2, 4, 6) for j in range(5)], 1)


smooth(['body_bonnet'], lambda c: Z[0] < c[2] < Z[1] and abs(c[0]) < HALF and c[1] > LOW, terms, axis=1, label='bonnet')
bpy.ops.wm.save_mainfile()
