"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's rear bumper's corners (where it wraps round from the back to the
sides, outside the face bumpers.py fitted) in volpeTurbo.blend, which the AI-generated mesh left, and saves the file.
Run once, after bumpers.py; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/bumper_corners.py

The corners round both in plan and in height, so no fitted surface follows them; their paint is smoothed with
Taubin's method (surface.taubin), fading in from the face, the wheel arches and other colours.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import taubin  # noqa: E402

taubin('body_bumper_rear', lambda c: abs(c[0]) > 0.55 and -0.25 < c[1] < 0.1, label='rear bumper corners')
bpy.ops.wm.save_mainfile()
