"""
Irons the wipers out of the Hoshi 2.0 4WD's cowl in hoshi4wd.blend (the strip from the windscreen's foot to the
bonnet's rear edge, and the bonnet's rear edge itself) and saves the file; the AI-generated mesh had moulded the
wipers into the glass, the black cowl and the paint. Run once, after convert.py and bonnet_panel.py; the .blend is
the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/cowl.py

The wipers are folded lumps, so every vertex in the zone moves, whichever way it faces and whatever its colour. The
heights are fitted with blender/surface.py as smooth surfaces of width (even powers: they are symmetric) and length:
first the windscreen's glass, then the cowl with a piecewise linear profile along the length that keeps the bend
from the windscreen into the cowl.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (0.3, 0.92)  # from low on the windscreen to past the wipers' tips on the bonnet
HALF = 0.6  # inside the bonnet's shut lines and the windscreen's pillars
LOW = 0.33  # below this the faces are inside the car
ALONG = np.arange(0.27, 0.9501, 0.04)  # the profile's corners along the length
SCREEN = (0.0, 0.47)  # the windscreen's glass, from its top to the cowl


def terms(x, z):
    t = [x ** i for i in (2, 4)]
    step = ALONG[1] - ALONG[0]
    for h in ALONG:
        hat = np.clip(1 - np.abs(z - h) / step, 0, 1)
        t += [hat, hat * x * x]
    return np.stack(t, 1)


def screen_terms(x, z):
    return np.stack([x ** i * z ** j for i in (0, 2, 4) for j in range(4)], 1)


# The windscreen's glass first: the wipers crinkled its lower half too.
smooth(['body'], lambda c: SCREEN[0] < c[2] < SCREEN[1] and c[1] > LOW, screen_terms, axis=1, square=0.3, move=-1.0,
       limit=0.035, fade=0.03, colours=('glass',), label='windscreen')
smooth(['body', 'body_bonnet'], lambda c: Z[0] < c[2] < Z[1] and abs(c[0]) < HALF and c[1] > LOW, terms, axis=1,
       square=0.3, move=-1.0, limit=0.05, fade=0.03, colours=('paint', 'black', 'glass'), label='cowl')
bpy.ops.wm.save_mainfile()
