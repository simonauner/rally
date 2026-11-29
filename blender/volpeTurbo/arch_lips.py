"""
Irons the creases out of the Volpe 2.0 Turbo 16V's wheel arch lips (the band where each box flare rolls into the
wheel well, which the wing scripts left alone) and the front wings' tips ahead of the front wheels, in
volpeTurbo.blend, which the AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/arch_lips.py

The lips roll round two ways and the tips turn round the front corner, so no fitted surface follows them; their
paint is smoothed with Taubin's method (surface.taubin), fading in from the wheel well's black, the doors' and
bumpers' seams and other colours.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import taubin  # noqa: E402

ARCHES = ((1.066, -0.219, 0.375), (-1.414, -0.219, 0.362))  # the axles (z, y) and the arches' radius
BAND = (-0.01, 0.09)  # the lip's band, out from the arch's radius


def inside(c):
    if abs(c[0]) < 0.6 or c[1] < -0.32:
        return False
    lip = any(BAND[0] < np.hypot(c[2] - z, c[1] - y) - r < BAND[1] for z, y, r in ARCHES)
    tip = 1.45 < c[2] < 1.85 and c[1] < 0.22
    return lip or tip


taubin('body', inside, label='arch lips')
bpy.ops.wm.save_mainfile()
