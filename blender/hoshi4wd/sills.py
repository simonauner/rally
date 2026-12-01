"""
Replaces the Hoshi 2.0 4WD's sills with patches of few polygons bent to fit the car's high-resolution source, and
saves the file. Run once, after tail.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/sills.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

A sill is the strip under the door, between the wheel arches. Its upper side is its neighbours' lower edges as
their own scripts have them (the front wing's behind the arch, the door's, the quarter panel's ahead of the arch),
and its lower side is where the surface has turned so far under the car that it can no longer be seen from the
side. Its ends stop 15 mm short of the arches: the walls there, behind the front wheel and ahead of the rear one,
stand across the sill, and a cut that close along them leaves them in shreds.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import DOOR_BOTTOM, FRONT_ARCH, REAR_ARCH, WHEELS, arch, joined  # noqa: E402
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

SHORT = 0.015
FRONT, REAR = arch(WHEELS[0], FRONT_ARCH)[-1] - (SHORT, 0), arch(WHEELS[1], REAR_ARCH)[0] + (SHORT, 0)
LOW = -0.258
SILL = [
    joined([FRONT, DOOR_BOTTOM[-1]], DOOR_BOTTOM[::-1], [DOOR_BOTTOM[0], REAR]),
    [REAR, (REAR[0], LOW)],
    [(REAR[0], LOW), (FRONT[0], LOW)],
    [(FRONT[0], LOW), FRONT],
]

source = load(args[0])
for side, tag in ((1, 'L'), (-1, 'R')):
    # The upper side is pinned: the door's lower edge stays where it is (a door's large triangles show every
    # millimetre their corners move), and the sill, narrow as it is, shifts as a whole to meet it.
    fit(source, f'sill {tag}', 'body', 'paint', 'side', SILL, side=side, detail=0.03, degree=6, rough=0.04, pin=(0,),
        thin=True, reach=0.015, tolerance=0.003)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
