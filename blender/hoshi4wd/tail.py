"""
Replaces the Hoshi 2.0 4WD's tail above the rear bumper with patches of few polygons bent to fit the car's
high-resolution source, and saves the file. Run once, after bumpers.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/tail.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The tail is drawn in the 'round' view, as the rear bumper is (ends.py): (the angle from straight behind the axis in
degrees, y). Its panels' outlines are the source's seams, measured in that view as the lowest point of the
radius's short waves, and where they meet a panel already rebuilt, that panel's edge read off the model:

- The hatch's rear face, from the seam along its lower edge (which is the tail lamps' upper edge further out) up
  to where it turns into the deck under the spoiler, between the hatch's shut lines. The handle's pocket is a tray.
- The panel between the tail lamps, down to the bumper. The number plate's recess is a tray, painted as the
  source's is, with the plate a quad in it where the source has it.
- The corner above each tail lamp, between the hatch's shut line, the seam along the shoulder and the quarter
  panel's rear edge.

The deck under the spoiler, the spoiler and the lamps' lenses stay as they were.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from ends import REAR_AXIS, REAR_TOP, box, mirrored, plate, unrolled  # noqa: E402
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

SEAM = 38  # the hatch's shut line down the tail
HATCH_BOTTOM = unrolled((0, 0.383), (10, 0.383), (15, 0.380), (20, 0.378), (22, 0.375), (25, 0.375), (30, 0.370),
                        (35, 0.370), (SEAM, 0.365))
HATCH_TOP = unrolled((0, 0.52), (10, 0.52), (20, 0.518), (25, 0.51), (30, 0.498), (34, 0.48), (36, 0.47), (SEAM, 0.463))
HANDLE = dict(outline=box(-5.6, 5.6, 0.4715, 0.504, 0.01), depth=0.012, inner=0.8, colour='paint')

LAMP_INNER = unrolled((21, 0.207), (20.2, 0.24), (20, 0.27), (20.4, 0.31), (21, 0.36), (21, 0.378))
BETWEEN_TOP = unrolled((0, 0.383), (10, 0.383), (15, 0.380), (20, 0.378), (21, 0.378))
RECESS = dict(outline=box(-14.8, 14.8, 0.176, 0.367, 0.03), depth=0.045, inner=0.85, colour='paint')
PLATE = (0.15, (0.19, 2.259), (0.35, 2.226))  # half its width, and its lower and upper edge as (y, how far back)

# The corner above the left tail lamp, round it from the hatch's shut line at the lamp: the lamp's upper edge, the
# quarter panel's rear edge, the seam along the shoulder and the hatch's shut line.
CORNER = [
    unrolled((SEAM, 0.365), (40, 0.360), (45, 0.348), (50, 0.323), (52, 0.298), (53.3, 0.295)),
    unrolled((53.3, 0.295), (53.09, 0.31), (52.14, 0.343), (51.31, 0.38), (49.78, 0.42), (48.14, 0.456)),
    unrolled((48.14, 0.456), (45, 0.456), (40, 0.458), (SEAM, 0.463)),
    unrolled((SEAM, 0.463), (SEAM, 0.365)),
]

source = load(args[0])
# Only what is within 10 mm of the hatch's face and the corners is taken for their old faces: the deck under the
# spoiler starts right behind the face's upper edge (between the lamps the old recess's walls lie deeper). And the
# hatch's face is fitted to what is inside its outline only: just above it is the spoiler.
across = dict(side=-1, pivot=REAR_AXIS, detail=0.03, degree=6, rough=0.04, thin=True, reach=0.01, tolerance=0.003)
fit(source, 'hatch face', 'body_bootlid', 'paint', 'round',
    [mirrored(HATCH_BOTTOM), [HATCH_BOTTOM[-1], HATCH_TOP[-1]], mirrored(HATCH_TOP)[::-1],
     [(-a, y) for a, y in (HATCH_TOP[-1], HATCH_BOTTOM[-1])]], mirror=True, recesses=[HANDLE], margin=0, **across)
fit(source, 'panel between the tail lamps', 'body', 'paint', 'round',
    [mirrored(REAR_TOP[:3]), LAMP_INNER, mirrored(BETWEEN_TOP)[::-1], [(-a, y) for a, y in LAMP_INNER[::-1]]],
    mirror=True, recesses=[RECESS], **across | dict(reach=0.03))
half, (low, low_back), (high, high_back) = PLATE
plate('body', [(half, low_back, low), (-half, low_back, low), (-half, high_back, high), (half, high_back, high)])
for tag, sign in (('L', 1), ('R', -1)):
    fit(source, f'tail corner {tag}', 'body', 'paint', 'round', [[(sign * a, y) for a, y in line] for line in CORNER],
        **across)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
