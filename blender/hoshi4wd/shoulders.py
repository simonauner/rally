"""
Rebuilds the Hoshi 2.0 4WD's rear shoulders: fits the quarter panels again up to a line below the shoulder's crest,
a strip along the crest from above, and the C-pillars' feet out to the quarter panels' new edge, and saves the
file. Run once, after lamps.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/shoulders.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

side_panels.py fitted the quarter panels from the side, up to the hatch's shut line on the shoulder's crest, and
before a fit read the source past its outline. From the side the crest is seen edge on: there the panels came out
4 to 15 mm too high, and below it the right one up to 2 cm too low. A strip laid over the crest afterwards has to
cut the panel, whose large triangles show the cut as a ledge.

So the two meet along a line both views see well instead, where the source's shoulder slopes 35 degrees: from the
C-pillar's foot's rear end out over the shoulder and back to the quarter panel's rear edge, 3 to 5 cm below the
crest and 3 cm above the fuel flap. It is measured on the source as car (x, z, y), so the side view has it as (z, y)
and the top view as (x, z):

- The strip, drawn from above, from the hatch's shut line out to 4 mm past that line.
- The quarter panel, drawn from the side as side_panels.py has it but with that line as its upper side behind the
  C-pillar's foot. It is fitted after the strip, so the strip is trimmed to it and the panel is not cut.
- The C-pillar's foot, as pillars.py has it, but out to 2 mm short of the quarter panel's new edge on each side. The
  refitted panel's edge is not where the old one's was, and the right panel's lies up to 6 mm further out than the
  left one's, which pillars.py measured for both: that left a slit up to 15 mm wide on the right. Fitted last, it
  also replaces what the quarter panel's cut did to the old foot.
"""

import os
import sys

import bpy
import numpy as np

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import FLAP, HATCH_SEAM, HATCH_SEAM_REAR, QUARTER  # noqa: E402
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

FOOT = (0.6945, -1.59), (0.699, -1.59)  # the C-pillar's foot's rear end (pillars.py)
REAR = -1.97
# The line the quarter panel and the strip meet along, from the foot's end out over the shoulder and back to the
# quarter panel's rear edge: as car (x, z, y) on the source, the same within 2 mm on both sides.
MEET = [(0.699, -1.59, 0.484), (0.735, -1.62, 0.4503), (0.77, -1.65, 0.4231), (0.76, -1.7, 0.4229),
        (0.75, -1.75, 0.4229), (0.74, -1.8, 0.4234), (0.73, -1.85, 0.4248), (0.73, -1.9, 0.4211),
        (0.73, -1.94, 0.4186), (0.73, REAR, 0.4165)]
LAP = 0.004  # how far the strip goes past the line: the quarter panel is fitted after it, and trims it
INNER = [FOOT[0]] + [p for p in HATCH_SEAM + HATCH_SEAM_REAR if REAR <= p[1] < FOOT[0][1]]
OUTER = [(x + LAP, z) for x, z, _ in MEET[:1:-1]]
STRIP = [INNER, [INNER[-1], OUTER[0]], OUTER, [OUTER[-1], (MEET[1][0] + LAP, MEET[1][1] + LAP), FOOT[1], FOOT[0]]]
# The quarter panel as side_panels.py has it, but from the C-pillar's foot back its upper side is that line.
# A point a centimetre to either side of the corner at the foot's end keeps it a corner.
cut = QUARTER[0].index((-1.6, 0.483))
turn = [(z, y) for _, z, y in MEET]
near = [tuple(np.add(turn[0], 0.01 * np.subtract(p, turn[0]) / np.hypot(*np.subtract(p, turn[0]))))
        for p in (QUARTER[0][cut - 1], turn[1])]
PANEL = [QUARTER[0][:cut] + [near[0], turn[0], near[1]] + turn[1:], [turn[-1]] + QUARTER[1][1:]] + QUARTER[2:]

# The quarter panels' upper edge beside the C-pillar's foot once they are refitted, from the rear forwards: its
# vertices, read out of the model on each side after the two fits above (thinning leaves the two panels different
# ones). The foot's outer side follows them 2 mm short: a vertex that near is moved onto the foot's edge, none is cut.
QUARTER_EDGE = {
    'L': [(0.6992, -1.585), (0.7055, -1.564), (0.7166, -1.521), (0.7263, -1.478), (0.7348, -1.435), (0.7425, -1.392),
          (0.7494, -1.349), (0.7554, -1.307)],
    'R': [(0.7041, -1.585), (0.7113, -1.564), (0.7234, -1.521), (0.7289, -1.478), (0.737, -1.435), (0.7453, -1.392),
          (0.7525, -1.349), (0.7586, -1.307)],
}
FOOT_FRONT = [(0.735, -1.283), (0.697, -1.25), (0.6595, -1.15), (0.637, -1.1)]  # round the quarter window's point


def foot(tag):
    edge = [(x - 0.002, z) for x, z in QUARTER_EDGE[tag]]
    return [HATCH_SEAM[2:9] + [FOOT[0]], list(FOOT), [FOOT[1]] + edge + [(edge[-1][0] + 0.001, -1.3)] + FOOT_FRONT,
            [FOOT_FRONT[-1], HATCH_SEAM[2]]]


source = load(args[0])
for tag, sign in (('L', 1), ('R', -1)):
    def side(outline):
        return [[(sign * x, z) for x, z in line] for line in outline]

    fit(source, f'shoulder {tag}', 'body', 'paint', 'top', side(STRIP), detail=0.015, thin=True, reach=0.02,
        tolerance=0.0015)
    fit(source, f'quarter panel {tag}', 'body', 'paint', 'side', PANEL, side=sign, detail=0.015, thin=True,
        reach=0.02, tolerance=0.003, recesses=[FLAP] if tag == 'L' else [])
    fit(source, f'C-pillar foot {tag}', 'body', 'paint', 'top', side(foot(tag)), detail=0.015, thin=True,
        reach=0.02, tolerance=0.003)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
