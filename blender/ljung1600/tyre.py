"""
Replaces the tyre of the wheel in ljung1600.blend or ljung2000.blend, whose AI-generated mesh had a flap of tread
lifting off over a third of the way round, with a clean tyre turned about the axle (blender/tyre.py), and saves
the file. The rim stays. Run once on each Ljung; the .blend is the source after that.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung1600/tyre.py
    blender -b blender/ljung2000/ljung2000.blend -P blender/ljung1600/tyre.py

The section is measured on the old tyre where it was whole: 0.298 m to the tread, about 0.21 m wide, seated on the
rim at 0.19 m (the rim's lip is at 0.204 m).
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tyre  # noqa: E402

tyre.replace(0.298, 0.108, 0.19, -0.003)
bpy.ops.wm.save_mainfile()
