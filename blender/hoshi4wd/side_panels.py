"""
Replaces the Hoshi 2.0 4WD's front wings and rear quarter panels with patches of few polygons bent to fit the car's
high-resolution source, and saves the file. Run once, after door_panels.py and window_frames.py; the .blend is the
source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/side_panels.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The old model had neither as a panel of its own: both were part of the shell, and stay in it. Their outlines are
the source's lines, seen from the side: the shut lines against the door and the bonnet, the seams against the
bumpers, the lamps' edges, the wheel arches' lips (where the width jumps, every 20 degrees round the wheel; the
panel ends within the 10 mm that jump takes, so nothing of the old lip is left beside it) and, for the quarter panel, the hatch's shut line along its top and the quarter window's frame. Between that
frame's point and the hatch's line the panel is cut straight across the C-pillar's foot; the pillar above, the
strip above the tail lamp and the sills below stay as they were. Inside each arch a black band takes the old lip's
place. The left quarter panel has the fuel flap.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import DOOR_FRONT, FLAP, FRONT_ARCH, QUARTER, REAR_ARCH, WHEELS, arch, joined  # noqa: E402
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

def raised(line, by=0.005):
    """A shut line against a panel fitted from above, but for its ends that much higher: the two panels' edges are
    then not left a few millimetres apart with gaps between, the one from above is trimmed to this one's."""
    return [line[0]] + [(z, y + by) for z, y in line[1:-1]] + [line[-1]]


# The front wing, round it from its top rear corner at the door: the bonnet's shut line on its crest, the head
# lamp's rear edge and the bumper's seam, the arch, and the door's shut line.
WING = [
    raised([DOOR_FRONT[-1], (0.585, 0.40), (0.65, 0.397), (0.7, 0.391), (0.8, 0.38), (0.9, 0.37), (1.0, 0.359),
            (1.1, 0.348), (1.2, 0.335), (1.3, 0.321), (1.4, 0.30), (1.5, 0.2745), (1.55, 0.2575), (1.6, 0.241)]),
    [(1.6, 0.241), (1.583, 0.214), (1.563, 0.18), (1.568, 0.146), (1.592, 0.108), (1.63, 0.093), (1.635, 0.06),
     (1.635, -0.2)],
    joined([(1.635, -0.2), arch(WHEELS[0], FRONT_ARCH)[0]], arch(WHEELS[0], FRONT_ARCH),
           [arch(WHEELS[0], FRONT_ARCH)[-1], DOOR_FRONT[0]]),
    DOOR_FRONT,
]


def lip(wheel, radii, end=180):
    """The band from an arch's lip 20 mm in towards the wheel, down to the liner: its four sides."""
    outer, inner = arch(wheel, radii, end), arch(wheel, radii, end, 0.025)
    return [outer, [outer[-1], inner[-1]], inner[::-1], [inner[0], outer[0]]]


source = load(args[0])
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'front wing {tag}', 'body', 'paint', 'side', WING, side=side, detail=0.015, thin=True, reach=0.02,
        tolerance=0.003)
    fit(source, f'quarter panel {tag}', 'body', 'paint', 'side', QUARTER, side=side, detail=0.015, thin=True,
        reach=0.02, tolerance=0.003, recesses=[FLAP] if tag == 'L' else [])
    # What was left of the old lips inside the arches came out of the cuts as teeth: a black band instead, ruled
    # from each panel's edge down to the liner.
    fit(None, f'front arch lip {tag}', 'body', 'black', 'side', lip(WHEELS[0], FRONT_ARCH), side=side, pin=(0, 2),
        tolerance=0.004)
    fit(None, f'rear arch lip {tag}', 'body', 'black', 'side', lip(WHEELS[1], REAR_ARCH, 174), side=side, pin=(0, 2),
        tolerance=0.004)

if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
