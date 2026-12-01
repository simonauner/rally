"""
Replaces the tyre of the wheel in soraTurbo.blend with a clean tyre turned about the axle (blender/tyre.py), and
saves the file. The wheel was cut out of a mesh where the wheels were grown into the body (base.py) and thinned, so
its tyre is faceted and open where it met the arch. The gold rim stays; its edge is rounded onto the tyre's bead.
Run once, after convert.py; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/tyre.py

The section is measured on the source: 0.333 m to the tread (RADIUS in base.py), 0.29 m wide, seated at the rim's
lip (0.24 m, RIM_R in convert.py).
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tyre  # noqa: E402

tyre.replace(0.333, 0.145, 0.24, 0.0, round_rim=True)
bpy.ops.wm.save_mainfile()
