"""
Gives ljung1600.blend an exhaust as the loose part 'exhaust' (blender/tailpipe.py): an oval silencer behind the rear
axle and a round tailpipe straight back out of it, at the left corner as on the real car, and saves the file. Without
it the game draws a plain rod. Run once; the .blend is the source after that.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung1600/exhaust.py

The rear bumper's lower valance stands about 22 cm in front of the bar's face (z = -2.02, down to y = -0.26) and
runs flat forward from there. The pipes come out through a notch pressed up into the valance's lower edge and end
under the bar; the silencer hangs under the flat part, ahead of the valance and inboard of the left rear wheel.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tailpipe  # noqa: E402

PIPES, Y, R = [0.48], -0.27, 0.033
tailpipe.press(['body_bumper_rear'], (0.435, 0.525), (-2.08, -1.96), Y + R + 0.01)
tailpipe.build(PIPES, Y, R, -2.12, (0.47, -0.29, 0.12, 0.055, -1.99, -1.6))
bpy.ops.wm.save_mainfile()
