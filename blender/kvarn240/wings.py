"""
Replaces the Kvarn 240's front wings and rear quarters with patches of few polygons bent to fit the car's
high-resolution source, and saves the file. Run once, after patches.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/wings.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead. See blender/patch.py for the
method.

Each is one patch seen from the side, read off blender/seam_map.py's maps of the source. Its lower edge runs outside
the wheel arch's lip, which stays the old mesh, and above the bumper. A front wing goes from the front door's shut
line (patches.py's FRONT_EDGE) to ahead of the headlamp, up to under the crest where the side rolls over to the
bonnet. A rear quarter goes from the rear door's shut line (patches.py's REAR_EDGE, as far down as it runs above
the arch) to ahead of the tail lamp, up to where the side rolls in to the deck: below the C-pillar's foot, where a higher edge
leaves a pit in the old mesh.
"""

import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]


def arc(z, y, r, a0, a1, n=8):
    """Points on a circle round a wheel's middle (z, y), from a0 to a1 degrees (0 = forwards, 90 = up)."""
    return [(z + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), y + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)))
            for i in range(n + 1)]


# Seen from the side, car (z, y). The front wing's sides in order: along the sill, over the arch and above the
# bumper; up ahead of the headlamp; back under the crest; down the door's shut line.
SILL, OVER_BUMPER = -0.258, -0.045
# The axles' height and the circle round each wheel the patches stop at, 3 cm outside the arches' openings.
AXLE, LIP = -0.2545, 0.375
FRONT = [
    [(0.477, SILL), *arc(1.0725, AXLE, LIP, 180, 34), (1.5, OVER_BUMPER), (1.67, OVER_BUMPER)],
    [(1.67, OVER_BUMPER), (1.67, 0.198)],
    [(1.67, 0.198), (1.55, 0.213), (1.4, 0.23), (1.2, 0.255), (0.9, 0.28), (0.7, 0.292), (0.516, 0.295)],
    [(0.516, 0.295), (0.516, 0.18), (0.51, 0.02), (0.494, -0.16), (0.477, SILL)]]
# The rear quarter's: over the arch and above the bumper rearwards; up ahead of the tail lamp; forwards under the
# deck; down the door's shut line.


def rear(top):
    """The rear quarter's sides, with its upper edge's heights at z -1.75, -1.5 and -1.3."""
    return [
    [*arc(-1.404, AXLE, LIP, 55, 146), (-2.19, OVER_BUMPER)],
    [(-2.19, OVER_BUMPER), (-2.19, 0.29)],
    [(-2.19, 0.29), (-1.95, 0.302), (-1.75, top[0]), (-1.5, top[1]), (-1.3, top[2]), (-1.18, 0.335)],
    [(-1.18, 0.335), (-1.2, 0.28), (-1.206, 0.18), (-1.204, 0.1), (-1.189, 0.052)]]


# Left and right: the old mesh round the C-pillar's feet differs, and each side's edge is the one that leaves no pit
# or streak in it.
REAR_TOPS = {'L': (0.305, 0.308, 0.318), 'R': (0.305, 0.3, 0.312)}

source = load(args[0])
for side, tag in ((1, 'L'), (-1, 'R')):
    # Started at the top, so that the door's line comes second: the rows are spaced along the second side, and
    # along the short one at the lamp they would stop 2 cm apart there, far wider at the door.
    fit(source, f'front wing {tag}', 'body', 'paint', 'side', FRONT[2:] + FRONT[:2], side=side, detail=0.015, limit=800)
    fit(source, f'rear quarter {tag}', 'body', 'paint', 'side', rear(REAR_TOPS[tag]), side=side, detail=0.015, limit=600)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
