"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's bumpers (their faces, inside the corners where they wrap round to
the sides) in volpeTurbo.blend, which the AI-generated mesh left, and saves the file. Run once; the .blend is the
source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/bumpers.py

Each bumper's depth is fitted with surface.py as a smooth surface of width (even powers: they are symmetric) and
height. Their sections have steps (the front one's lower lip, the rear one's rounded top), which a polynomial would
smear, so the fit carries a piecewise linear profile in height that changes smoothly across the width. The
intakes, plates and lamps (other colours, or loose parts on them) stay put.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

HALF = 0.62  # inside the corners


def profile(y0, y1):
    heights = np.linspace(y0, y1, int(round((y1 - y0) / 0.04)) + 1)

    def terms(x, y):
        t = [x ** i * y ** j for i in (0, 2, 4, 6) for j in range(3)]
        step = heights[1] - heights[0]
        for h in heights:
            hat = np.clip(1 - np.abs(y - h) / step, 0, 1)
            t += [hat, hat * x * x, hat * x ** 4]
        return np.stack(t, 1)
    return terms


smooth(['body_bumper_front'], lambda c: abs(c[0]) < HALF and -0.33 < c[1] < 0.0 and c[2] > 1.6,
       profile(-0.34, 0.0), axis=2, move=0.3, label='front bumper')
smooth(['body_bumper_rear'], lambda c: abs(c[0]) < HALF and -0.25 < c[1] < 0.1 and c[2] < -1.9,
       profile(-0.26, 0.12), axis=2, sign=-1, move=0.3, label='rear bumper')
bpy.ops.wm.save_mainfile()
