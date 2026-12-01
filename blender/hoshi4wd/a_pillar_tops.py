"""
Paints the upper half of the Hoshi 2.0 4WD's A-pillars and gives the windscreen its upper corners back, with
patches of few polygons bent to fit the car's high-resolution source, and saves the file. Run once, after wing.py
and before blender/hidden.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/a_pillar_tops.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

From the pillar's middle to the roof there were 6 to 8 cm of black between the two glasses, where the source has
paint, and a black wedge on the windscreen beside it:

- pillars.py painted the A-pillar's lower half and let the door window's black frame reach the windscreen higher up.
  The frame is 25 mm wide along the glass, but seen from above twice that on the steep pillar, and reached in over
  the windscreen's edge.
- glass.py drew the windscreen's side as a straight line to its upper corner, but a patch's corners are rounded,
  and this one between two long sides by several centimetres. What the old windscreen had outside the rounding
  was painted black as the glass's seal, and under the door's frame nothing was left at all.

Both patches are drawn from above, as car (x, z) on the left side, up to the windscreen's upper corner:

- The windscreen's corner: glass, 45 mm wide inside the windscreen's straight edge, from z = 0.21, where the black
  wedge had its point. The edge is now straight all the way up.
- The pillar: paint, from the lower half's upper end at z = 0.15, between that edge and a line 8 mm short of the
  door glass's edge, read off the model on both sides (they agree within 2 mm). It laps over the door's frame,
  which is trimmed to it: what is left of the frame along the pillar is that 8 mm, a seal. Towards the roof the
  line runs out to the roof's edge, so the seal widens into the frame above the door again.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

LOW, HIGH = 0.15, -0.10  # the lower half's upper end, and the windscreen's upper corner
SCREEN = [(0.56, HIGH), (0.6247, LOW)]  # the windscreen's edge
# The windscreen's corner reaches 6 cm further down along that edge: the black wedge's point was there.
REACH = [SCREEN[0], tuple(a + (b - a) * 1.24 for a, b in zip(*SCREEN))]
INSIDE = [(x - 0.045, z) for x, z in REACH]
CORNER = [INSIDE, [INSIDE[-1], REACH[-1]], REACH[::-1], [REACH[0], INSIDE[0]]]
DOOR = [(0.668, LOW), (0.656, 0.12), (0.648, 0.10), (0.640, 0.08), (0.6335, 0.06), (0.6265, 0.04), (0.621, 0.02),
        (0.6155, 0.0), (0.611, -0.02), (0.6065, -0.04), (0.598, -0.07), (0.585, HIGH)]  # 8 mm short of the door glass
PILLAR = [SCREEN, [SCREEN[-1], DOOR[0]], DOOR, [DOOR[-1], SCREEN[0]]]

source = load(args[0])
for tag, sign in (('L', 1), ('R', -1)):
    for name, colour, outline in (('windscreen corner', 'glass', CORNER), ('A-pillar top', 'paint', PILLAR)):
        fit(source, f'{name} {tag}', 'body', colour, 'top', [[(sign * x, z) for x, z in line] for line in outline],
            detail=0.015 if colour == 'paint' else None, thin=True, reach=0.02, tolerance=0.003)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
