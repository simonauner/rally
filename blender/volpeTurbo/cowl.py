"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's cowl (between the windscreen's foot and the bonnet's rear edge) in
volpeTurbo.blend and saves the file; the AI-generated mesh had moulded the wipers into it. Run once; the .blend is the
source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/cowl.py

The wipers go: their blade is a bar of glass faces at the windscreen's foot that don't lean like the screen, which
are painted, and their arms are lumps in the paint, which the fit irons out. Both are folded, so the fit moves every
paint vertex in the zone, whichever way it faces. The cowl's height is fitted with
surface.py as a smooth surface of width (even powers: it is symmetric) and length, with a piecewise linear profile
along the length that keeps the step down to the bonnet's rear edge.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402

Z = (0.66, 0.86)  # from the windscreen's foot to the bonnet's rear edge
HALF = 0.6
ALONG = np.arange(0.63, 0.8901, 0.03)  # the profile's corners along the length
SCREEN = Vector((0, 0.51, 0.86))  # the windscreen's normal (Blender coordinates: up and forward)


def paint_blade():
    me = bpy.data.objects['body'].data
    mats = [m.name for m in me.materials]
    bm = bmesh.new()
    bm.from_mesh(me)
    blade = [f for f in bm.faces if f.material_index == mats.index('glass') and -f.calc_center_median().y > 0.68
             and abs(f.calc_center_median().x) < HALF and f.normal.dot(SCREEN) < 0.9]
    for f in blade:
        f.material_index = mats.index('paint')
    bm.to_mesh(me)
    bm.free()
    print(f'cowl: {len(blade)} glass faces of the wiper blade painted')


def terms(x, z):
    t = [x ** i for i in (2, 4)]
    step = ALONG[1] - ALONG[0]
    for h in ALONG:
        hat = np.clip(1 - np.abs(z - h) / step, 0, 1)
        t += [hat, hat * x * x]
    return np.stack(t, 1)


paint_blade()
smooth(['body'], lambda c: Z[0] < c[2] < Z[1] and abs(c[0]) < HALF and c[1] > 0.33, terms, axis=1, square=0.3,
       move=-1.0, limit=0.035, fade=0.03, label='cowl')
bpy.ops.wm.save_mainfile()
