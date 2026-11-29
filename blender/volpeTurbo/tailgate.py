"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's tailgate panel (between the tail lamps, under the rear screen) in
volpeTurbo.blend, which the AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/tailgate.py

The panel's depth is fitted as a smooth surface of its width (even powers: it is symmetric) and height, from above
its bottom lip to under the screen, and inside its rounded corners. The reversing lamps sit on it as loose units, so
the panel round them stays put.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Y = (0.2, 0.5)  # from above the bottom lip to under the rear screen
HALF = 0.6
# The reversing lamps' outlines (x, y, z of their corners in car coordinates), widened by a margin.
LAMPS = []
for name in ('reverse_L', 'reverse_R'):
    o = bpy.data.objects[name]
    c = np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices])
    c = np.stack([c[:, 0], c[:, 2], -c[:, 1]], 1)
    LAMPS.append((c.min(0) - 0.01, c.max(0) + 0.01))


def terms(x, y):
    return np.stack([x ** i * y ** j for i in (0, 2, 4) for j in range(4)], 1)


def inside(c):
    return (Y[0] < c[1] < Y[1] and abs(c[0]) < HALF and c[2] < -1.9
            and not any((lo[:2] < c[:2]).all() and (c[:2] < hi[:2]).all() for lo, hi in LAMPS))


smooth(['body_bootlid'], inside, terms, axis=2, sign=-1, fade=0.03, label='tailgate')
bpy.ops.wm.save_mainfile()
