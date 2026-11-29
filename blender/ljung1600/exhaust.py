"""
Gives ljung1600.blend an exhaust as the loose part 'exhaust' (blender/tailpipe.py): an oval silencer behind the rear
axle and a round tailpipe straight back out of it, under the right of the rear bumper, and saves the file. Without it
the game draws a plain rod. Run once; the .blend is the source after that.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung1600/exhaust.py

The silencer hangs just below the bumper's underside (y = -0.28) from behind the rear axle to the bumper's rear
end; the pipes end just behind the bumper's rear face (z = -2.251).
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tailpipe  # noqa: E402

tailpipe.build([-0.35], -0.335, 0.03, -2.265, (-0.35, -0.335, 0.11, 0.045, -2.12, -1.8))
bpy.ops.wm.save_mainfile()
