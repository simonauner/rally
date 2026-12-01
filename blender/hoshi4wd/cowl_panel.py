"""
Replaces the Hoshi 2.0 4WD's cowl, the strip between the windscreen's foot and the bonnet's rear edge, with a black
patch of few polygons, and saves the file. Run once, after glass.py and panels.py; the .blend is the source after
that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/cowl_panel.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The strip was the crumpled rest of the old windscreen's foot and of the old bonnet part, 1,300 triangles of it. Its
long sides are the windscreen's base (as in glass.py) and the bonnet's rear edge (as in panels.py), and it is
pinned to both, so it meets the glass and the bonnet's lip at their own heights.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# Seen from above, car (x, z): the windscreen's base, and the bonnet's rear edge from the middle out to its corner.
BASE = [(-0.71, 0.4795), (-0.625, 0.5505), (-0.375, 0.6119), (0.0, 0.635), (0.375, 0.6119), (0.625, 0.5505),
        (0.71, 0.4795)]
BONNET_REAR = [(0.0, 0.738), (0.05, 0.7365), (0.1, 0.731), (0.2, 0.719), (0.3, 0.707), (0.4, 0.692), (0.5, 0.6705),
               (0.55, 0.651), (0.6, 0.6395), (0.65, 0.617), (0.7, 0.5935), (0.722, 0.585)]
rear = [(-x, z) for x, z in BONNET_REAR[:0:-1]] + BONNET_REAR  # from the right corner to the left

fit(load(args[0]), 'cowl', 'body', 'black', 'top', [BASE, [BASE[-1], rear[-1]], rear[::-1], [rear[0], BASE[0]]],
    mirror=True, pin=(0, 2))
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
