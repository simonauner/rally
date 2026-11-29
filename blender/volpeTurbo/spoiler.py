"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's roof spoiler (the upper face of its wing, which stands above the
roof's end, inside its end plates) in volpeTurbo.blend, which the AI-generated mesh left, and saves the file.
Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/spoiler.py

The face's height is fitted with surface.py as a smooth surface of width (even powers: it is symmetric) and length,
with a piecewise linear profile along the length that keeps the wing's section.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (-1.48, -1.33)  # the wing's upper face, from its trailing edge to its leading edge
HALF = 0.5  # inside the end plates
ALONG = np.arange(-1.5, -1.3099, 0.03)  # the profile's corners along the length


def terms(x, z):
    t = [x ** i for i in (2, 4)]
    step = ALONG[1] - ALONG[0]
    for h in ALONG:
        hat = np.clip(1 - np.abs(z - h) / step, 0, 1)
        t += [hat, hat * x * x]
    return np.stack(t, 1)


smooth(['body'], lambda c: Z[0] < c[2] < Z[1] and abs(c[0]) < HALF and c[1] > 0.86, terms, axis=1, square=0.3,
       limit=0.02, fade=0.03, label='spoiler')
bpy.ops.wm.save_mainfile()
