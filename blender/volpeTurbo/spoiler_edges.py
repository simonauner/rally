"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's roof spoiler's wing (its leading and trailing edges and underside,
round the upper face spoiler.py fitted) in volpeTurbo.blend, which the AI-generated mesh left, and saves the file.
Run once, after spoiler.py; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/spoiler_edges.py

The wing is a thin plate whose section turns back on itself, so no fitted surface follows its edges; its paint is
smoothed with Taubin's method (surface.taubin), which keeps the plate's thickness, inside its end plates. The
vertices move only in the wing's section; along its span they would slide far.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import taubin  # noqa: E402

taubin('body', lambda c: abs(c[0]) < 0.55 and c[1] > 0.83 and -1.5 < c[2] < -1.34, rounds=20, fade=0.02,
       axes=(1, 2), label='spoiler edges')
bpy.ops.wm.save_mainfile()
