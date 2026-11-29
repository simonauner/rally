"""
Irons the dents out of the bottom of the Volpe 2.0 Turbo 16V's tailgate panel (from its lower lip over the bumper up
past the reversing lamps) in volpeTurbo.blend, which the AI-generated mesh left, and saves the file. Run once, after
tailgate.py; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/tailgate_lip.py

tailgate.py began above the lip. Here the panel's depth is fitted with surface.py down to the lip, with a piecewise
linear profile in height that keeps the lip's roll under; it overlaps tailgate.py's zone so the two meet smoothly.
The reversing lamps sit on the panel as loose units, so the panel round them stays put.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Y = (0.09, 0.36)  # from the lip up past the reversing lamps
HALF = 0.6
UP = np.arange(0.07, 0.3801, 0.03)  # the profile's corners up the panel
LAMPS = []
for name in ('reverse_L', 'reverse_R'):
    o = bpy.data.objects[name]
    c = np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices])
    c = np.stack([c[:, 0], c[:, 2], -c[:, 1]], 1)
    LAMPS.append((c.min(0) - 0.01, c.max(0) + 0.01))


def terms(x, y):
    t = [x ** i for i in (2, 4)]
    step = UP[1] - UP[0]
    for h in UP:
        hat = np.clip(1 - np.abs(y - h) / step, 0, 1)
        t += [hat, hat * x * x]
    return np.stack(t, 1)


def inside(c):
    return (Y[0] < c[1] < Y[1] and abs(c[0]) < HALF and c[2] < -1.9
            and not any((lo[:2] < c[:2]).all() and (c[:2] < hi[:2]).all() for lo, hi in LAMPS))


smooth(['body_bootlid'], inside, terms, axis=2, sign=-1, move=0.3, limit=0.02, fade=0.03, label='tailgate lip')
bpy.ops.wm.save_mainfile()
