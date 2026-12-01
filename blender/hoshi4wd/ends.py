"""
What the scripts that rebuild the Hoshi 2.0 4WD's two ends in the 'round' view share (bumpers.py, tail.py,
lamps.py): lines drawn as (degrees round the upright axis, y), the two axes, the head lamps' places and sockets,
the seam along the rear bumper's top, the tail's corners, and the number plates. Importing it changes nothing.
"""

import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import rounded_rect  # noqa: E402


def unrolled(*points):
    """A line of (degrees round the axis, y) points as the round view has them."""
    return [(np.radians(a), y) for a, y in points]


def mirrored(half):
    """A line across the car from its left half, from the middle out."""
    return [(-a, y) for a, y in half[:0:-1]] + half


def box(a0, a1, y0, y1, r):
    """A rounded rectangle from degrees a0 to a1 and heights y0 to y1, in steps of 4 degrees at most: a tray's edge
    is straight between its points, and round the car's end a long one would cut through the surface."""
    pts = rounded_rect(np.radians(a0), np.radians(a1), y0, y1, r, 2)
    out = []
    for (a, y), (b, z) in zip(pts, pts[1:] + pts[:1]):
        n = int(np.ceil(np.hypot(b - a, z - y) / np.radians(4)))
        out += [(a + (b - a) * i / n, y + (z - y) * i / n) for i in range(n)]
    return out


def socket(a0, a1, y0, y1, points, grow=0.004):
    """A lamp's socket: the oval that spans a lens from degrees a0 to a1 and heights y0 to y1, a little wider all
    round."""
    turn = np.linspace(0, 2 * np.pi, points, endpoint=False)
    return list(zip(np.radians((a0 + a1) / 2) + (np.radians(a1 - a0) / 2 + grow) * np.cos(turn),
                    (y0 + y1) / 2 + ((y1 - y0) / 2 + grow) * np.sin(turn)))


def plate(part, corners):
    """A number plate in the part: a quad through the Blender points, given anticlockwise as seen from outside."""
    part = bpy.data.objects[part]
    if 'plate' not in part.data.materials:
        part.data.materials.append(bpy.data.materials['plate'])
    bm = bmesh.new()
    bm.from_mesh(part.data)
    bm.faces.new([bm.verts.new(p) for p in corners]).material_index = list(part.data.materials).index(
        bpy.data.materials['plate'])
    bm.to_mesh(part.data)
    bm.free()


FRONT_AXIS, REAR_AXIS = 0.99, -1.36
# The head lamps' lenses as the converted model had them, each from degrees a0 to a1 and heights y0 to y1 on the
# left: the inner and the outer one.
HEAD_LAMPS = (20.6, 30.8, 0.05, 0.207), (36.1, 52.5, 0.073, 0.233)
# The seam along the rear bumper's top: under the tail lamps, and stepping down round the number plate's recess.
REAR_TOP = unrolled((0, 0.153), (17, 0.153), (21, 0.207), (52, 0.207))
TAIL_SEAM = 38  # the hatch's shut line down the tail
# The corner above the left tail lamp, round it from the hatch's shut line at the lamp: the lamp's upper edge, the
# quarter panel's rear edge, the seam along the shoulder and the hatch's shut line.
TAIL_CORNER = [
    unrolled((TAIL_SEAM, 0.365), (40, 0.360), (45, 0.348), (50, 0.323), (52, 0.298), (53.3, 0.295)),
    unrolled((53.3, 0.295), (53.09, 0.31), (52.14, 0.343), (51.31, 0.38), (49.78, 0.42), (48.14, 0.456)),
    unrolled((48.14, 0.456), (45, 0.456), (40, 0.458), (TAIL_SEAM, 0.463)),
    unrolled((TAIL_SEAM, 0.463), (TAIL_SEAM, 0.365)),
]
