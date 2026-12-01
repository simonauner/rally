"""
Replaces the Hoshi 2.0 4WD's roof and bonnet with patches of few polygons bent to fit the car's high-resolution
source, and saves the file. Run once, after glass.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/panels.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The outlines are measured on the source, as the lowest point of the height's short waves along lines across them:
the roof's sides are the seams along its edges (2 mm deep), between the windscreen's and the rear screen's top
edges. The bonnet is the source's own, out to its shut lines along the wings' crests, and so wider than the part
bonnet_panel.py cut out at |x| = 0.62; what that part had behind and beside the new one goes back to the shell.
Its air vent is made from the source too, as a black tray in a hole in the patch.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]


def mirrored(half):
    """A line across the car from its left half, car (x, z) from the middle out."""
    return [(-x, z) for x, z in half[:0:-1]] + half


# Seen from above, car (x, z).
ROOF_SIDE = [(0.56, -0.1), (0.566, -0.2), (0.558, -0.3), (0.554, -0.4), (0.5545, -0.5), (0.558, -0.6), (0.562, -0.7),
             (0.571, -0.8), (0.56, -0.9), (0.53, -0.9875)]
# The bonnet's rear edge (12 mm ahead of the gap to the cowl, and rounded in the middle, where the two halves'
# measurements meet in a point), its side from the rear corner forwards, and its front edge over the grille and
# lamps out to the front corner.
BONNET_REAR = [(0.0, 0.738), (0.05, 0.7365), (0.1, 0.731), (0.2, 0.719), (0.3, 0.707), (0.4, 0.692), (0.5, 0.6705), (0.55, 0.651),
               (0.6, 0.6395), (0.65, 0.617), (0.7, 0.5935), (0.722, 0.585)]
BONNET_SIDE = [(0.722, 0.585), (0.729, 0.65), (0.738, 0.7), (0.745, 0.78), (0.749, 0.9), (0.748, 1.0), (0.745, 1.1),
               (0.741, 1.2), (0.731, 1.3), (0.729, 1.4), (0.7155, 1.5), (0.704, 1.6)]
BONNET_FRONT = [(0.0, 1.785), (0.1, 1.781), (0.2, 1.776), (0.3, 1.77), (0.35, 1.762), (0.425, 1.747), (0.5, 1.7285),
                (0.55, 1.715), (0.6, 1.703), (0.625, 1.67), (0.65, 1.642), (0.675, 1.613), (0.704, 1.6)]
VENT = (-0.322, 1.17)  # a point in the air vent

source = load(args[0])
fit(source, 'roof', 'body', 'paint', 'top',
    [[(-0.56, -0.1), (0.56, -0.1)], ROOF_SIDE, [(0.53, -0.9875), (-0.53, -0.9875)],
     [(-x, z) for x, z in ROOF_SIDE[::-1]]], mirror=True, detail=0.015)
fit(source, 'bonnet', 'body_bonnet', 'paint', 'top',
    [mirrored(BONNET_REAR), BONNET_SIDE, mirrored(BONNET_FRONT)[::-1], [(-x, z) for x, z in BONNET_SIDE[::-1]]],
    mirror=True, detail=0.015, recesses=[dict(at=VENT, reach=0.25, colour='black')], whole=True, limit=500)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
