"""
Replaces the tyre of the wheel in henry1800.blend with a clean tyre turned about the axle (blender/tyre.py), and
saves the file. The wheel was cut out of a mesh where the wheels were fused to the body, and torn sheets of the
arch came along as rubber on its inner side, showing above the tyre in the arches. The white rim stays; its
saw-toothed outer edge is rounded onto the tyre's bead. Run once;
the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/tyre.py

The section is measured on the old tyre where it was whole: 0.306 m to the tread (WHEEL_R in convert.py), about
0.24 m wide, seated just inside the rim's lip (0.209 m).
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tyre  # noqa: E402

tyre.replace(0.306, 0.12, 0.205, 0.01, round_rim=True)
bpy.ops.wm.save_mainfile()
