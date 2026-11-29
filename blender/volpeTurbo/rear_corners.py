"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's rear corners (where each side turns round into the tail, round the
tail lamp, between the rear wing that rear_wings.py fitted and the tailgate) in volpeTurbo.blend, which the
AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/rear_corners.py

The corner turns in plan and tucks in towards the top, so no fitted surface follows it; its paint is smoothed with
Taubin's method (surface.taubin), fading in from the tail lamp, the tailgate's seam, the bumper and other colours.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import taubin  # noqa: E402

taubin('body', lambda c: abs(c[0]) > 0.58 and c[2] < -1.8 and 0.08 < c[1] < 0.55, label='rear corners')
bpy.ops.wm.save_mainfile()
