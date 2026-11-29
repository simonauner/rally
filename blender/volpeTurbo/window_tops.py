"""
Irons the kinks out of the tops of the Volpe 2.0 Turbo 16V's door windows in volpeTurbo.blend, and saves the file.
Run once, after windows.py; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/window_tops.py

The top of each window is a strip of glass on the body above the door's glass, and their seam zigzags in and out by
a centimetre. windows.py fitted the doors' glass but left the seam and the strip, and a fit can't reach the strip
(above the data it extrapolates into the black rail). The glass across the seam is smoothed with Taubin's method
instead (surface.taubin), the body and the doors together so the seam moves as one, and only sideways, so the
windows' outlines stay where they are. The black rail and frames stay put.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import taubin  # noqa: E402

PARTS = ['body'] + [f'body_door_{p}_{s}' for p in ('front', 'rear') for s in 'LR']

taubin(PARTS, lambda c: c[1] > 0.55 and abs(c[0]) > 0.45 and -1.05 < c[2] < 0.15, axes=(0,), colours=('glass',),
       fade=0.03, label='window tops')
bpy.ops.wm.save_mainfile()
