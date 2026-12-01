"""
Replaces the Hoshi 2.0 4WD's tyre and rim with clean ones of the same measurements as on the car's high-resolution
source, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/wheel.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead.

The converted wheel had a tyre that was not round (its radius went from 0.303 to 0.315 m) and a rim with a torn
edge, whose lip had come out in the tyre's colour: 4,800 triangles, which the game draws four times.

The tyre (blender/tyre.py) is measured on the source's four wheels, from outside towards the axle: the tread is
flat at 0.300 m over 14 cm and the sidewalls stand 0.105 m out and 0.125 m in from the wheel's middle. It gets the
physics' wheel radius, 0.305 m, so it stands on the ground. It is seated at 0.205 m, where the source's sidewall
steps out from the rim's lip.

The rim (blender/rim.py) is measured on the source's front left wheel, where the model's wheel stands: three broad
spokes round a domed hub, in white as before.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
import rim  # noqa: E402
import tyre  # noqa: E402
from hoshi_patch import load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

BEAD = 0.205
tyre.replace(0.305, 0.115, BEAD, -0.01)
rim.replace(load(args[0]), 3, 'white', BEAD, -0.09)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
