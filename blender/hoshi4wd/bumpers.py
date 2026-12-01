"""
Replaces the Hoshi 2.0 4WD's bumpers with patches of few polygons bent to fit the car's high-resolution source,
and saves the file. Run once, after side_panels.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/bumpers.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

A bumper goes round the car's corners, so it is drawn unrolled round an upright axis a metre inside it (the 'round'
view): (the angle from straight ahead of or behind the axis in degrees, y). The old bumper parts were cut out as
boxes; what they had outside the new ones goes back to the shell.

The rear one's outline is the source's seams, measured in that view as the lowest point of the radius's short
waves: the seam under the tail lamps, which steps down round the number plate's recess, the seams against the
quarter panels, and its lower edge, just above where the surface turns under the car.

The front one is the whole nose: from the bonnet's front edge and the wings' front edges (as panels.py and
side_panels.py have them, read off the model in this view) down to where the surface turns under. Its openings are
trays, black and a few polygons each, with outlines measured in the source, on the face just outside each opening's
bevel: the grille, the slot under it, the air intake and the slits at the corners. So are the pockets behind the
indicators and the head lamps' sockets (painted, as the source's are), whose outlines span the lenses the model
already has. The number plate is a quad in front of the intake, where the source has it.
"""

import os
import sys

import bpy
import numpy as np

import bmesh  # noqa: E402

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outline import rounded_rect  # noqa: E402
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]


def unrolled(*points):
    """A line of (degrees round the axis, y) points as the round view has them."""
    return [(np.radians(a), y) for a, y in points]


def mirrored(half):
    """A line across the car from its left half, from the middle out."""
    return [(-a, y) for a, y in half[:0:-1]] + half


REAR_AXIS = -1.36
REAR_TOP = unrolled((0, 0.153), (17, 0.153), (21, 0.207), (52, 0.207))
REAR_SIDE = unrolled((52, 0.207), (52.1, 0.1), (52.1, 0.0), (51.7, -0.05), (51.1, -0.10), (50.8, -0.135))
REAR_BOTTOM = unrolled((0, -0.10), (25, -0.10), (40, -0.115), (50.8, -0.135))

FRONT_AXIS = 0.99
FRONT_TOP = unrolled((0, 0.237), (7.2, 0.237), (14.3, 0.234), (21, 0.2255), (24.4, 0.2205), (29.3, 0.2255), (34.1, 0.226),
                     (37.2, 0.225), (40.1, 0.229), (42.6, 0.2355), (44.9, 0.244), (47.3, 0.2535), (49.1, 0.2575),
                     (50.46, 0.241))
FRONT_SIDE = unrolled((50.46, 0.241), (52.45, 0.214), (54.57, 0.18), (54.8, 0.146), (53.84, 0.108), (51.86, 0.093),
                      (51.69, 0.06), (51.69, -0.02), (51.51, -0.1), (51.2, -0.2), (50.8, -0.25))
FRONT_BOTTOM = unrolled((0, -0.25), (50.8, -0.25))
PLATE = (0.31, -0.178, -0.06, 1.992)  # half its width, its lower and upper edge, how far ahead it stands


def box(a0, a1, y0, y1, r):
    """A rounded rectangle from degrees a0 to a1 and heights y0 to y1, in steps of 4 degrees at most: a tray's edge
    is straight between its points, and round the nose a long one would cut through the surface."""
    pts = rounded_rect(np.radians(a0), np.radians(a1), y0, y1, r, 2)
    out = []
    for (a, y), (b, z) in zip(pts, pts[1:] + pts[:1]):
        n = int(np.ceil(np.hypot(b - a, z - y) / np.radians(4)))
        out += [(a + (b - a) * i / n, y + (z - y) * i / n) for i in range(n)]
    return out


def oval(a0, a1, y0, y1, points, grow=0.004):
    """The oval that spans a lens from degrees a0 to a1 and heights y0 to y1, a little wider all round."""
    turn = np.linspace(0, 2 * np.pi, points, endpoint=False)
    return list(zip(np.radians((a0 + a1) / 2) + (np.radians(a1 - a0) / 2 + grow) * np.cos(turn),
                    (y0 + y1) / 2 + ((y1 - y0) / 2 + grow) * np.sin(turn)))


def both(outline, **tray):
    """A tray on the left and its twin on the right, black unless given a colour."""
    tray = dict(colour='black') | tray
    return [dict(outline=outline, **tray), dict(outline=[(-a, y) for a, y in outline], **tray)]


FRONT_TRAYS = [
    dict(outline=box(-15.6, 15.6, 0.046, 0.134, 0.02), depth=0.045, inner=0.9, colour='black'),  # the grille
    dict(outline=box(-19.9, 19.9, -0.021, 0.011, 0.012), depth=0.04, inner=0.9, colour='black'),  # the slot under it
    dict(outline=box(-33.6, 33.6, -0.212, -0.05, 0.03), depth=0.12, inner=1.06, colour='black'),  # the air intake
    *both(box(35.3, 45.5, -0.203, -0.162, 0.012), depth=0.04, inner=0.9),  # the slits at the corners
    *both(box(34.9, 45.9, -0.104, -0.046, 0.01), depth=0.015, inner=0.9),  # behind the indicators
    *both(oval(20.6, 30.8, 0.05, 0.207, 12), depth=0.05, colour='paint', floor='black'),  # the inner head lamps' sockets
    *both(oval(36.1, 52.5, 0.073, 0.233, 16), depth=0.05, colour='paint', floor='black'),  # the outer ones'
]

source = load(args[0])
fit(source, 'rear bumper', 'body_bumper_rear', 'paint', 'round',
    [mirrored(REAR_TOP), REAR_SIDE, mirrored(REAR_BOTTOM)[::-1], [(-a, y) for a, y in REAR_SIDE[::-1]]],
    side=-1, pivot=REAR_AXIS, mirror=True, detail=0.015, degree=8, rough=0.12, thin=True, whole=True, reach=0.03,
    tolerance=0.003)
fit(source, 'front bumper', 'body_bumper_front', 'paint', 'round',
    [mirrored(FRONT_TOP), FRONT_SIDE, mirrored(FRONT_BOTTOM)[::-1], [(-a, y) for a, y in FRONT_SIDE[::-1]]],
    pivot=FRONT_AXIS, mirror=True, detail=0.03, degree=8, rough=0.04, recesses=FRONT_TRAYS, thin=True, whole=True,
    reach=0.1, tolerance=0.003, limit=600)
part = bpy.data.objects['body_bumper_front']
if 'plate' not in part.data.materials:
    part.data.materials.append(bpy.data.materials['plate'])
bm = bmesh.new()
bm.from_mesh(part.data)
half, low, high, ahead = PLATE
bm.faces.new([bm.verts.new((x, -ahead, y)) for x, y in ((-half, low), (half, low), (half, high), (-half, high))]
             ).material_index = list(part.data.materials).index(bpy.data.materials['plate'])
bm.to_mesh(part.data)
bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
