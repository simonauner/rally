"""
Irons the crumples out of the Kvarn 240's cowl (between the windscreen's base and the bonnet's rear edge), which the
AI-generated mesh left as a ragged lip that pokes up in front of the glass, and saves the file. Run once, after
screens.py and before blender/reduce.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/cowl.py

The cowl is curved in plan like the windscreen's base, so its height is fitted with blender/surface.py against the
distance s from the base, with a piecewise linear profile in s (hats a step apart, times 1 and x²: it is symmetric)
that keeps its fall towards the bonnet. The glass and the bonnet's seam stay where they are: the glass's triangles are
large, and smoothing them folds the screen.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

# The windscreen's base as (|x|, z), as in screens.py.
BASE_X = [0.0, 0.2, 0.38, 0.5, 0.6, 0.68, 0.8]
BASE_Z = [0.655, 0.652, 0.635, 0.587, 0.553, 0.506, 0.42]
HALF = 0.62  # out to the A-pillars' feet, which are crumpled junctions no surface fits
S = (-0.01, 0.10)  # from the base to past the bonnet's edge, which is its own part
STEP = 0.015
ALONG = np.arange(S[0], S[1] + STEP / 2, STEP)


def s_of(x, z):
    return z - np.interp(np.abs(x), BASE_X, BASE_Z)


def terms(x, z):
    s = s_of(x, z)
    t = [x ** 2]
    for h in ALONG:
        hat = np.clip(1 - np.abs(s - h) / STEP, 0, 1)
        t += [hat, hat * x * x]
    return np.stack(t, 1)


smooth(['body'], lambda c: abs(c[0]) < HALF and c[1] > 0.3 and S[0] < s_of(c[0], c[2]) < S[1], terms, axis=1,
       square=0.3, move=-1.0, limit=0.03, fade=0.03, label='cowl')
bpy.ops.wm.save_mainfile()
