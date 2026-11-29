"""
Replaces the exhaust pipe in soraTurbo.blend, a solid chrome lump from the AI-generated mesh, with an oval silencer
under the rear bumper and a round tailpipe straight back out of it (blender/tailpipe.py), and saves the file. Run
once; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/exhaust.py

The pipe runs under the left of the rear bumper (whose lower edge is at y = -0.20 there) and ends flush with the
bumper's rear face. The flaps of the shroud the lump sat in, which hang below the bumper round the pipe, and the
ragged roof of its pocket are pressed onto one plane at the bumper's flat underside, so the exhaust hangs under a
smooth surface and no hole opens.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tailpipe  # noqa: E402

# The shroud: body and rear bumper vertices round the pipe, from its pocket's roof down, behind the bumper's face.
FLAPS_X, FLAPS_Z, FLAPS_TOP, UNDERSIDE_Y = (0.28, 0.64), (-2.32, -1.9), -0.15, -0.195


def flatten_flaps():
    n = 0
    for obj in (bpy.data.objects['body'], bpy.data.objects['body_bumper_rear']):
        mw, inv = obj.matrix_world, obj.matrix_world.inverted()
        for v in obj.data.vertices:
            w = mw @ v.co
            if FLAPS_X[0] < w.x < FLAPS_X[1] and FLAPS_Z[0] < -w.y < FLAPS_Z[1] and w.z < FLAPS_TOP:
                w.z = UNDERSIDE_Y
                v.co = inv @ w
                n += 1
        obj.data.update()
    print(f'pressed {n} shroud vertices flat')


flatten_flaps()
# The silencer fits between the bumper's underside and the floor dropping ahead of it (z -1.92).
tailpipe.build([0.455], -0.25, 0.045, -2.355, (0.455, -0.255, 0.1, 0.055, -2.22, -1.92))
bpy.ops.wm.save_mainfile()
