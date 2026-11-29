"""
Irons the crumples out of the Volpe 2.0 Turbo 16V's A-pillar feet (where the cowl, the front wing's top and the
windscreen pillar meet, by the mirror) in volpeTurbo.blend, which the AI-generated mesh left, and saves the file.
Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/pillar_feet.py

Three faces meet there, so no single fitted surface follows it. The paint in a box round each foot is smoothed with
Taubin's method instead (surface.taubin), fading in from the box's edges, other colours, the doors' seams and the
mirror.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import taubin  # noqa: E402

BOX = ((0.42, 0.82), (0.3, 0.6), (0.35, 0.85))  # |x|, y and z of the feet, in car coordinates

taubin('body', lambda c: all(lo < v < hi for v, (lo, hi) in zip((abs(c[0]), c[1], c[2]), BOX)), label='pillar feet')
bpy.ops.wm.save_mainfile()
