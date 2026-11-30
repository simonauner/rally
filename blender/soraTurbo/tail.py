"""
Irons the lumps out of the Sora 2.0 Turbo's tail (the panel round the tail lamps and the rear bumper's face, inside
the corners where they wrap round to the sides) in soraTurbo.blend, which the AI-generated mesh left, and saves the
file. Run once, after sides.py; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/tail.py

As blender/volpeTurbo/bumpers.py does: each face's depth is fitted with surface.py as a smooth surface of width (even
powers: it is symmetric) and height, with a piecewise linear profile in height for the bumper's rounded top. The
tail panel is smoothed with the boot lid so their seam stays closed. Plates and lamps (other colours, or loose parts
on them) stay put.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

HALF = 0.72  # inside the corners


def profile(y0, y1, step=0.04):
    heights = np.linspace(y0, y1, int(round((y1 - y0) / step)) + 1)

    def terms(x, y):
        t = [x ** i * y ** j for i in (0, 2, 4, 6) for j in range(3)]
        step = heights[1] - heights[0]
        for h in heights:
            hat = np.clip(1 - np.abs(y - h) / step, 0, 1)
            t += [hat, hat * x * x, hat * x ** 4]
        return np.stack(t, 1)
    return terms


smooth(['body_bumper_rear'], lambda c: abs(c[0]) < HALF and -0.17 < c[1] < 0.14 and c[2] < -2.1,
       profile(-0.18, 0.15, 0.06), axis=2, sign=-1, square=0.85, move=0.5, limit=0.015, label='rear bumper')
smooth(['body', 'body_bootlid'], lambda c: abs(c[0]) < HALF and 0.17 < c[1] < 0.5 and c[2] < -2.05,
       profile(0.15, 0.51, 0.06), axis=2, sign=-1, move=0.3, limit=0.03, label='tail panel')
bpy.ops.wm.save_mainfile()
