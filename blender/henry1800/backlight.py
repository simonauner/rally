"""
Irons the dent out of the middle of the Henry 1800's rear window in henry1800.blend, which the AI-generated mesh left,
and saves the file. Run once, after backlight_edge.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/backlight.py

The window's glass is moved in height onto a smooth surface fitted to it (the Volpe 2.0 Turbo 16V's surface.smooth):
a polynomial in its width and length, even in width so both sides stay alike. The move fades in from the window's
edges, where the glass meets the paint.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'volpeTurbo'))
from surface import smooth  # noqa: E402


def terms(x, z):
    return np.stack([np.ones_like(x), z, z * z, z ** 3, x * x, x * x * z, x * x * z * z, x ** 4, x ** 4 * z], 1)


smooth(['body'], lambda c: abs(c[0]) < 0.62 and c[1] > 0.48 and -1.65 < c[2] < -1.0, terms, axis=1,
       colours=('glass',), fade=0.06, label='rear window')
bpy.ops.wm.save_mainfile()
