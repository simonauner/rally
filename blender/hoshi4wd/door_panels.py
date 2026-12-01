"""
Replaces the Hoshi 2.0 4WD's door panels, the painted part of each door below the window, with patches of few
polygons bent to fit the car's high-resolution source, and saves the file. Run once, after glass.py; the .blend is
the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/door_panels.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The outline is the source's own, measured as the lowest point of the width's short waves along lines across the
shut lines: the lower edge of the window's seal, the shut line at the B-post, the door's bottom edge above the sill
and the shut line on the front wing. It is wider than the box doors.py cut out (z from -0.6 to 0.45); the wing's and
the rear quarter's faces inside it go. The handle is made from the source too, as a black oval tray in a hole in
the patch. The panels are fitted to within 3 mm, which they reach with a quarter fewer triangles than 2 mm.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# Seen from the side, car (z, y), round the door from its top front corner.
TOP = [(0.497, 0.39), (0.2, 0.3985), (0.04, 0.401), (-0.12, 0.405), (-0.28, 0.409), (-0.44, 0.4145), (-0.628, 0.42)]
REAR = [(-0.628, 0.42), (-0.633, 0.38), (-0.646, 0.34), (-0.655, 0.30), (-0.666, 0.22), (-0.661, 0.12),
        (-0.657, 0.06), (-0.647, 0.0), (-0.64, -0.06), (-0.63, -0.10), (-0.6125, -0.14), (-0.6, -0.154)]
BOTTOM = [(-0.6, -0.154), (-0.56, -0.171), (-0.52, -0.174), (-0.36, -0.176), (-0.28, -0.183), (-0.2, -0.185),
          (0.3, -0.189), (0.42, -0.193), (0.5, -0.19), (0.538, -0.178)]
FRONT = [(0.538, -0.178), (0.55, -0.16), (0.556, -0.13), (0.561, -0.08), (0.567, 0.0), (0.576, 0.06), (0.576, 0.14),
         (0.5755, 0.22), (0.562, 0.26), (0.554, 0.30), (0.5335, 0.34), (0.501, 0.38), (0.497, 0.39)]
HANDLE = (-0.49, 0.27)  # a point in the handle's pocket

source = load(args[0])
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'door panel {tag}', f'body_door_{tag}', 'paint', 'side', [TOP, REAR, BOTTOM, FRONT], side=side,
        detail=0.015, recesses=[dict(at=HANDLE, reach=0.15, colour='black', off=0.0015, oval=True)], tolerance=0.003)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
