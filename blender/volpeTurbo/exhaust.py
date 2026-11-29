"""
Gives volpeTurbo.blend an exhaust as the loose part 'exhaust' (blender/tailpipe.py): an oval silencer under the
floor ahead of the rear bumper and one big round tailpipe straight back out of it, left of centre and just under
the bumper's rounded lower edge as on the real car, and saves the file. Without it the game draws a plain rod. Run
once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/exhaust.py

The bumper's face is at z = -2.15 and its underside curls forward to its lowest (y = -0.28) at z = -1.95, so the
pipe runs under that curl and its mouth stands a little behind the face.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tailpipe  # noqa: E402

tailpipe.build([0.27], -0.285, 0.045, -2.17, (0.3, -0.295, 0.12, 0.04, -1.82, -1.45))
bpy.ops.wm.save_mainfile()
