"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's roof in volpeTurbo.blend, which the AI-generated mesh left, and saves
the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/roof.py

The roof's height is fitted as a smooth surface of its width (even powers: the roof is symmetric) and length, from
the windscreen's top back to in front of the spoiler, and stopping before the roof turns down at the sides.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (-1.15, 0.25)  # from in front of the spoiler to the windscreen's top
HALF = 0.5  # half the width, inside the roof's edges


def terms(x, z):
    return np.stack([x ** i * z ** j for i in (0, 2, 4) for j in range(5)], 1)


smooth(['body'], lambda c: Z[0] < c[2] < Z[1] and abs(c[0]) < HALF and c[1] > 0.6, terms, axis=1, label='roof')
bpy.ops.wm.save_mainfile()
