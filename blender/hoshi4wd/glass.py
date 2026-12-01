"""
Replaces the Hoshi 2.0 4WD's glass (windscreen, rear screen, door and quarter windows) with patches of few polygons
bent to fit the car's high-resolution source, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/glass.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.
The outlines are the ones screens.py and side_windows.py drew the glass along, each split into four sides; the
wipers go with the old windscreen.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# Seen from above, car (x, z): the windscreen's base along the cowl, and half the rear screen from the middle of
# its rear corner's rounding forwards to the roof.
BASE = [(-0.71, 0.4795), (-0.625, 0.5505), (-0.375, 0.6119), (0.0, 0.635), (0.375, 0.6119), (0.625, 0.5505),
        (0.71, 0.4795)]
REAR_SIDE = [(0.5, -1.97), (0.56, -1.9), (0.585, -1.78), (0.578, -1.605), (0.57, -1.398), (0.562, -1.176),
             (0.548, -1.0), (0.53, -0.9875)]
REAR_EDGE = [(-0.5, -1.97), (-0.42, -2.0), (0.42, -2.0), (0.5, -1.97)]
# Seen from the side, car (z, y): the opening's top from the A-pillar's foot back to the quarter window's point,
# the belt line under it, and the B-post between the two windows.
TOP = [(0.2225, 0.4125), (0.2075, 0.525), (0.05, 0.6525), (-0.1, 0.6975), (-0.325, 0.72), (-0.565, 0.7305),
       (-0.85, 0.705), (-1.0, 0.66), (-1.12, 0.6), (-1.21, 0.54), (-1.2475, 0.48)]
BELT_MID = (-0.565, 0.438)
POST = (-0.62, -0.585)


def between(a, b, z):
    return z, a[1] + (z - a[0]) * (b[1] - a[1]) / (b[0] - a[0])


post_top = [between(TOP[5], TOP[6], z) for z in POST]
post_belt = [between(BELT_MID, TOP[-1], z) for z in POST]
DOOR = [[post_belt[1], BELT_MID, TOP[0]], TOP[:2], TOP[1:6] + [post_top[1]], [post_top[1], post_belt[1]]]
QUARTER = [[TOP[-1], post_belt[0]], [post_belt[0], post_top[0]], [post_top[0]] + TOP[6:8], TOP[7:]]

source = load(args[0])
fit(source, 'windscreen', 'body', 'glass', 'top',
    [BASE, [BASE[-1], (0.56, -0.1)], [(0.56, -0.1), (-0.56, -0.1)], [(-0.56, -0.1), BASE[0]]], mirror=True, seal=True)
fit(source, 'rear screen', 'body_bootlid', 'glass', 'top',
    [REAR_EDGE, REAR_SIDE, [REAR_SIDE[-1], (-REAR_SIDE[-1][0], REAR_SIDE[-1][1])],
     [(-x, z) for x, z in REAR_SIDE[::-1]]], mirror=True, seal=True)
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'door window {tag}', f'body_door_{tag}', 'glass', 'side', DOOR, side=side, seal=True)
    fit(source, f'quarter window {tag}', 'body', 'glass', 'side', QUARTER, side=side, seal=True)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
