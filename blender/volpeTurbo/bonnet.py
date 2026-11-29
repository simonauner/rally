"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's bonnet in volpeTurbo.blend, which the AI-generated mesh left, and
saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/bonnet.py

The bonnet's height is fitted as a smooth surface of its width (even powers: it is symmetric) and length, from behind
the cowl to before it turns down over the grille, and out to before it turns down into the wings. Upward faces under
it (the engine bay's) are left out by height.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (0.78, 1.6)  # from in front of the cowl to before the front edge
HALF = 0.5  # stops before the bonnet turns down into the wings
LOW = 0.22  # below this the faces are inside the car


def terms(x, z):
    return np.stack([x ** i * z ** j for i in (0, 2, 4, 6) for j in range(5)], 1)


smooth(['body'], lambda c: Z[0] < c[2] < Z[1] and abs(c[0]) < HALF and c[1] > LOW, terms, axis=1, label='bonnet')
bpy.ops.wm.save_mainfile()
