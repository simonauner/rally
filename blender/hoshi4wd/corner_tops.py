"""
Replaces the ledge on top of each of the Hoshi 2.0 4WD's tail corners, under the wing's end, with a patch of few
polygons bent to fit the car's high-resolution source, fits the tail's corners again up to it, and saves the file.
Run once, after wing_feet.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/corner_tops.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

Behind the quarter panel the shoulder goes on round the tail's corner as a ledge, between the foot of the wing's
end and the tail's face, and runs out to a point where the two meet at 40 degrees round the corner. tail.py fitted
the corner in the 'round' view up to the hatch's shut line at the wing's foot, and so with the ledge in it, seen
edge on; what it left there was in torn pieces with a hole on the right.

As on the shoulder (shoulders.py) the two now meet along a line both views see well, where the source turns down
from the ledge and slopes 40 degrees: from the quarter panel's upper rear corner round to where the ledge ends. It
is measured on the source, the same within 3 mm on both sides, as (degrees round the rear axis, y) and as car (x, z):

- The ledge, drawn from above, from the hatch's shut line at the wing's foot out to 4 mm past that line, and from
  the shoulder's strip back to the ledge's end.
- The tail's corner, as tail.py has it but with that line as its upper side. It is fitted after the ledge, so the
  ledge is trimmed to it and the corner is not cut.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from ends import REAR_AXIS, TAIL_CORNER, TAIL_SEAM, unrolled  # noqa: E402
from outlines import HATCH_SEAM_REAR  # noqa: E402
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# The line the ledge and the corner meet along, from the quarter panel's corner round the tail: (degrees, y, x, z).
MEET = [(50.1, 0.4165, 0.73, -1.97), (48, 0.4161, 0.7245, -2.0124), (47, 0.4208, 0.7167, -2.0283),
        (46, 0.4253, 0.7089, -2.0445), (45, 0.43, 0.7003, -2.0603), (44, 0.4347, 0.6908, -2.0753),
        (43, 0.439, 0.68, -2.0891), (42, 0.4426, 0.6681, -2.102), (41, 0.4461, 0.655, -2.1136),
        (40, 0.4498, 0.6409, -2.1237)]
LAP = 0.004  # how far the ledge goes past the line: the corner is fitted after it, and trims it
INNER = HATCH_SEAM_REAR[1:]  # from the shoulder's strip's rear end back along the wing's foot
OUTER = [(x + LAP, z) for _, _, x, z in MEET[::-1]]
LEDGE = [INNER, [INNER[-1], OUTER[0]], OUTER, [OUTER[-1], INNER[0]]]
# The corner: the quarter panel's rear edge now ends at the line, which is its upper side on to the hatch's shut line.
edge = [p for p in TAIL_CORNER[1] if p[1] < MEET[0][1]]
CORNER = [TAIL_CORNER[0], edge + unrolled(MEET[0][:2]), unrolled(*(p[:2] for p in MEET), (TAIL_SEAM, 0.463)),
          TAIL_CORNER[3]]

source = load(args[0])
for tag, sign in (('L', 1), ('R', -1)):
    fit(source, f'tail ledge {tag}', 'body', 'paint', 'top', [[(sign * x, z) for x, z in line] for line in LEDGE],
        detail=0.015, thin=True, reach=0.03, tolerance=0.0015)
    fit(source, f'tail corner {tag}', 'body', 'paint', 'round', [[(sign * a, y) for a, y in line] for line in CORNER],
        side=-1, pivot=REAR_AXIS, detail=0.03, degree=6, rough=0.04, thin=True, reach=0.01, tolerance=0.003)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
