"""
The outlines the Hoshi 2.0 4WD's side is rebuilt along, seen from the side as car (z, y), shared by the scripts
that fit patches to them (glass.py, door_panels.py, window_frames.py, side_panels.py, sills.py, shoulders.py,
cowl_ends.py, bonnet_sides.py), and the hatch's shut line seen from above (pillars.py, shoulders.py, wing_feet.py,
corner_tops.py). Only numbers and geometry: importing it changes nothing.
"""

import os
import sys

import numpy as np
from mathutils import Vector

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outline import rounded_rect  # noqa: E402
from hoshi_patch import rounded  # noqa: E402

W = 0.025  # the window frames' width, as FRAME in side_windows.py

# The side windows' opening (side_windows.py): its top from the A-pillar's foot back to the quarter window's point,
# the belt line under it, and the B-post between the two windows.
TOP = [(0.2225, 0.4125), (0.2075, 0.525), (0.05, 0.6525), (-0.1, 0.6975), (-0.325, 0.72), (-0.565, 0.7305),
       (-0.85, 0.705), (-1.0, 0.66), (-1.12, 0.6), (-1.21, 0.54), (-1.2475, 0.48)]
BELT_MID = (-0.565, 0.438)
POST = (-0.62, -0.585)


def between(a, b, z):
    return z, a[1] + (z - a[0]) * (b[1] - a[1]) / (b[0] - a[0])


post_top = [between(TOP[5], TOP[6], z) for z in POST]
post_belt = [between(BELT_MID, TOP[-1], z) for z in POST]
# The two windows' glass, each as four sides round it, counter-clockwise from its belt.
door_belt, door_front, door_top = [post_belt[1], BELT_MID, TOP[0]], TOP[:2], TOP[1:6] + [post_top[1]]
quarter_belt, quarter_top, quarter_rear = [TOP[-1], post_belt[0]], [post_top[0]] + TOP[6:8], TOP[7:]
DOOR_GLASS = [door_belt, door_front, door_top, [post_top[1], post_belt[1]]]
QUARTER_GLASS = [quarter_belt, [post_belt[0], post_top[0]], quarter_top, quarter_rear]

# The door panel, round it from its top front corner: the lower edge of the window's seal, the shut line at the
# B-post, the bottom edge above the sill and the shut line on the front wing. Measured on the source as the lowest
# point of the width's short waves along lines across them.
DOOR_TOP = [(0.497, 0.39), (0.2, 0.3985), (0.04, 0.401), (-0.12, 0.405), (-0.28, 0.409), (-0.44, 0.4145), (-0.628, 0.42)]
DOOR_REAR = [(-0.628, 0.42), (-0.633, 0.38), (-0.646, 0.34), (-0.655, 0.30), (-0.666, 0.22), (-0.661, 0.12),
             (-0.657, 0.06), (-0.647, 0.0), (-0.64, -0.06), (-0.63, -0.10), (-0.6125, -0.14), (-0.6, -0.154)]
DOOR_BOTTOM = [(-0.6, -0.154), (-0.56, -0.171), (-0.52, -0.174), (-0.36, -0.176), (-0.28, -0.183), (-0.2, -0.185),
               (0.3, -0.189), (0.42, -0.193), (0.5, -0.19), (0.538, -0.178)]
DOOR_FRONT = [(0.538, -0.178), (0.55, -0.16), (0.556, -0.13), (0.561, -0.08), (0.567, 0.0), (0.576, 0.06),
              (0.576, 0.14), (0.5755, 0.22), (0.562, 0.26), (0.554, 0.30), (0.5335, 0.34), (0.501, 0.38), (0.497, 0.39)]


def raised(line, by=0.005):
    """A shut line against a panel fitted from above, but for its ends that much higher: the two panels' edges are
    then not left a few millimetres apart with gaps between, the one from above is trimmed to this one's."""
    return [line[0]] + [(z, y + by) for z, y in line[1:-1]] + [line[-1]]


# The front wing's top edge, from the door's corner to the head lamp: the bonnet's shut line on the wing's crest.
WING_TOP = raised([DOOR_FRONT[-1], (0.585, 0.40), (0.65, 0.397), (0.7, 0.391), (0.8, 0.38), (0.9, 0.37), (1.0, 0.359),
                   (1.1, 0.348), (1.2, 0.335), (1.3, 0.321), (1.4, 0.30), (1.5, 0.2745), (1.55, 0.2575), (1.6, 0.241)])


def wing_edge(shell, sign, z):
    """The front wing's top edge seen from above, as the model has it on one side: its |x| at z. `shell` is the
    body's BVH tree. The wing's surface is read 1.5 and 4 mm under the edge and carried on up to it; seen from
    above the edge differs by up to 5 mm between the two sides."""
    line = rounded(WING_TOP)
    y = float(np.interp(z, line[:, 0], line[:, 1]))
    under = [sign * shell.ray_cast(Vector((sign * 1.5, -z, y - drop)), Vector((-sign, 0, 0)))[0].x
             for drop in (0.0015, 0.004)]
    return under[0] - (under[1] - under[0]) * 0.0015 / 0.0025


def normals(line):
    """Out of a window along a side of it: to the right of the way the side runs."""
    d = np.gradient(line, axis=0)
    return np.column_stack([d[:, 1], -d[:, 0]]) / np.linalg.norm(d, axis=1)[:, None]


def corner(a, b):
    """The outer point two frame bands share where side a ends and side b starts: W out from both, but at a sharp
    corner no further than 1.5 W from it."""
    na, nb = normals(rounded(a))[-1], normals(rounded(b))[0]
    m = (na + nb) / np.linalg.norm(na + nb)
    return np.asarray(a[-1]) + m * min(W / (m @ na), 1.5 * W)


def band(inner, start, end, outer=None):
    """The four sides of the frame band along a side of the glass, with its outer side's ends at the given points."""
    line = rounded(inner)
    if outer is None:
        outer = line + W * normals(line)
    outer = np.vstack([start, outer[1:-1], end])
    return [inner, [line[-1], outer[-1]], outer[::-1], [outer[0], line[0]]]


def door_edge(z):
    """The point of the door panel's top edge at z."""
    line = rounded(DOOR_TOP)[::-1]
    return np.array([z, np.interp(z, line[:, 0], line[:, 1])])


# The quarter window's frame: the outer points at its rear corners, and its ends at the B-post.
TOP_REAR, TAIL = corner(quarter_top, quarter_rear), corner(quarter_rear, quarter_belt)
QUARTER_START, QUARTER_FOOT = (POST[0], post_top[0][1] + W), (POST[0], post_belt[0][1] - W)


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


# Seen from above instead, as car (x, z) on the left side: the hatch's shut line, from the quarter window's upper edge
# back along the shoulder. The source has it as a groove; between z = -1.1 and -1.35 that is too faint to measure and
# the line is drawn straight through.
HATCH_SEAM = [(0.607, -1.0), (0.619, -1.05), (0.628, -1.1), (0.638, -1.2), (0.649, -1.3), (0.66, -1.4), (0.67, -1.45),
              (0.6775, -1.5), (0.69, -1.55), (0.695, -1.6), (0.695, -1.7), (0.6875, -1.75), (0.68, -1.8),
              (0.6725, -1.85), (0.665, -1.9)]
# The same line on behind the hatch's frame, along the foot of the wing's end and round onto the tail's corner.
HATCH_SEAM_REAR = [(0.657, -1.94), (0.651, -1.97), (0.648, -2.0), (0.643, -2.03), (0.638, -2.06), (0.635, -2.09),
                   (0.632, -2.12)]
# The upper edge of the wing's end where the hatch has it, which is the edge of the loose part 'wing' cut off level
# at y = 0.545: from the end's ridge at the hatch's frame rearwards.
WING_END = [(0.575, -1.9), (0.5775, -1.911), (0.582, -1.925), (0.59, -1.935), (0.591, -1.95), (0.5915, -2.0),
            (0.59, -2.035), (0.5875, -2.055), (0.585, -2.08), (0.583, -2.12)]
