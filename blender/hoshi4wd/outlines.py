"""
The outlines the Hoshi 2.0 4WD's side is rebuilt along, seen from the side as car (z, y), shared by the scripts
that fit patches to them (glass.py, door_panels.py, window_frames.py, side_panels.py, sills.py). Only numbers and
geometry: importing it changes nothing.
"""

import os
import sys

import numpy as np

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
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
