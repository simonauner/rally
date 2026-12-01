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
import numpy as np

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outline import rounded_rect  # noqa: E402
from outlines import DOOR_FRONT, DOOR_REAR, QUARTER_FOOT, TAIL, W, normals, quarter_belt  # noqa: E402
from hoshi_patch import fit, load, rounded  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

WHEELS = (1.065, -0.178), (-1.470, -0.178)  # the wheels' centres, front and rear (z, y)
# The arches' radii every 20 degrees from straight ahead of the wheel (0) over it to straight behind (180).
# Each is where the width has come out to the panel; 10 mm nearer the wheel it is the arch's liner. The rear arch
# is followed to 174 degrees: behind that the body's lower edge is above it.
FRONT_ARCH = [0.381, 0.378, 0.374, 0.369, 0.364, 0.365, 0.372, 0.377, 0.377, 0.383]
REAR_ARCH = [0.365, 0.377, 0.386, 0.3835, 0.376, 0.371, 0.375, 0.374, 0.37, 0.37]


def arch(wheel, radii, end=180, inset=0.005):
    """An arch's lip from ahead of the wheel to `end` degrees round it, a point every 2 degrees."""
    turn = np.arange(0, end + 1, 2)
    r = np.interp(turn, np.arange(0, 181, 20), radii) - inset
    return np.column_stack([wheel[0] + r * np.cos(np.radians(turn)), wheel[1] + r * np.sin(np.radians(turn))])


def joined(*lines):
    """Lines end to end as one side, with points close enough that the corners between them stay corners."""
    lines = [rounded(line) for line in lines]
    return np.vstack([lines[0]] + [line[1:] for line in lines[1:]])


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
# The rear quarter panel, round it from its top front corner at the door: the quarter window's frame, the cut across
# the C-pillar's foot and the hatch's shut line; the tail lamp's edge and the bumper's seam; the arch; the door.
frame = rounded(quarter_belt)
frame = (frame + W * normals(frame))[::-1]  # the frame's outer edge under the window, from the B-post rearwards
QUARTER = [
    [DOOR_REAR[0], QUARTER_FOOT] + [tuple(p) for p in frame[1:-1]] + [tuple(TAIL), (-1.6, 0.483), (-1.65, 0.471),
                                                                    (-1.7, 0.4625), (-1.8, 0.458), (-1.9, 0.457),
                                                                    (-1.97, 0.456)],
    [(-1.97, 0.456), (-1.97, 0.343), (-1.954, 0.275), (-1.98, 0.2125), (-1.99, 0.19), (-1.99, -0.12), (-1.982, -0.14),
     (-1.95, -0.15)],
    joined([(-1.95, -0.15), arch(WHEELS[1], REAR_ARCH, 174)[-1]], arch(WHEELS[1], REAR_ARCH, 174)[::-1],
           [arch(WHEELS[1], REAR_ARCH)[0], DOOR_REAR[-1]]),
    DOOR_REAR[::-1],
]

# The fuel flap on the left quarter panel: its outline, read off a side render of the source (a groove too fine to
# measure), as a painted plate 3 mm in with a black gap round it.
FLAP = dict(outline=rounded_rect(-1.756, -1.543, 0.256, 0.392, 0.02, 1), depth=0.003, inner=0.93, colour='black',
            floor='paint')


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
