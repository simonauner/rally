"""
Irons the wrinkles out of the Henry 1800's C-pillars (the paint between the rear window and the quarter windows'
frames, down to the rear deck) in henry1800.blend, which the AI-generated mesh left, and saves the file. Run once;
the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/c_pillars.py

The pillars curve two ways, so no fitted surface follows them; their paint is smoothed with Taubin's method (the
Volpe 2.0 Turbo 16V's surface.taubin), fading in from the rear window's glass, the boot lid's seam and the quarter
window's frame, which is left out (the zone ends 2 cm behind its rearmost crease).
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'volpeTurbo'))
from surface import taubin  # noqa: E402

SIDE = (0.5, 0.835)  # the rear window's sides: |x| + k y < d (convert.BACKLIGHT_SIDE)


def inside(c):
    x, y, z = abs(c[0]), c[1], c[2]
    frame = -1.42 + (y - 0.5) * 1.5  # 2 cm behind the quarter window's frame (its rearmost crease), sloping forward
    return x + SIDE[0] * y > SIDE[1] and x > 0.4 and 0.45 < y < 0.78 and -1.62 < z < frame


taubin('body', inside, rounds=30, fade=0.04, label='C-pillars')
bpy.ops.wm.save_mainfile()
