"""
Replaces the black frames round the Hoshi 2.0 4WD's side windows with bands of few polygons, and saves the file.
Run once, after glass.py and door_panels.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/window_frames.py [-- <out.blend>]

side_windows.py painted the frame onto the old mesh, 25 mm wide round the opening, and it was left as some 500
slivers a side in the doors alone. Each band here runs along one side of a window's glass (the sides glass.py gave
it) and is ruled between the glass's edge and the shell 25 mm outside it, so it needs no source; see
blender/hoshi4wd/hoshi_patch.py. Under the door's glass the band runs down to the door panel's top edge instead (door_panels.py),
and the B-post between the two windows is a band of its own. Where two bands meet at a corner of the glass they
share the corner's outer point. The bands are black and narrow, so 4 mm is near enough for them.
"""

import os
import sys

import bpy
import numpy as np

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import fit, rounded  # noqa: E402

W = 0.025  # the frame's width, as FRAME in side_windows.py

# Seen from the side, car (z, y). The windows' sides, as in glass.py:
TOP = [(0.2225, 0.4125), (0.2075, 0.525), (0.05, 0.6525), (-0.1, 0.6975), (-0.325, 0.72), (-0.565, 0.7305),
       (-0.85, 0.705), (-1.0, 0.66), (-1.12, 0.6), (-1.21, 0.54), (-1.2475, 0.48)]
BELT_MID = (-0.565, 0.438)
POST = (-0.62, -0.585)


def between(a, b, z):
    return z, a[1] + (z - a[0]) * (b[1] - a[1]) / (b[0] - a[0])


post_top = [between(TOP[5], TOP[6], z) for z in POST]
post_belt = [between(BELT_MID, TOP[-1], z) for z in POST]
door_belt, door_front, door_top = [post_belt[1], BELT_MID, TOP[0]], TOP[:2], TOP[1:6] + [post_top[1]]
quarter_belt, quarter_top, quarter_rear = [TOP[-1], post_belt[0]], [post_top[0]] + TOP[6:8], TOP[7:]
# The door panel's top edge, as in door_panels.py.
PANEL_TOP = rounded([(0.497, 0.39), (0.2, 0.3985), (0.04, 0.401), (-0.12, 0.405), (-0.28, 0.409), (-0.44, 0.4145),
                     (-0.628, 0.42)])


def normals(line):
    """Out of the window along a side: to the right of the way it runs (the outlines run counter-clockwise)."""
    d = np.gradient(line, axis=0)
    return np.column_stack([d[:, 1], -d[:, 0]]) / np.linalg.norm(d, axis=1)[:, None]


def corner(a, b):
    """The outer point two bands share where side a ends and side b starts: W out from both, but at a sharp
    corner no further than 1.5 W from it."""
    na, nb = normals(rounded(a))[-1], normals(rounded(b))[0]
    m = (na + nb) / np.linalg.norm(na + nb)
    return np.asarray(a[-1]) + m * min(W / (m @ na), 1.5 * W)


def band(inner, start, end, outer=None):
    """The four sides of the band along a side of the glass, with its outer side's ends at the given points."""
    line = rounded(inner)
    if outer is None:
        outer = line + W * normals(line)
    outer = np.vstack([start, outer[1:-1], end])
    return [inner, [line[-1], outer[-1]], outer[::-1], [outer[0], line[0]]]


def panel_top(z):
    return np.array([z, np.interp(z, PANEL_TOP[::-1, 0], PANEL_TOP[::-1, 1])])


front_top, top_rear, tail = corner(door_front, door_top), corner(quarter_top, quarter_rear), corner(quarter_rear, quarter_belt)
foot = panel_top(TOP[0][0] + W)  # under the door glass's front corner, on the door panel's edge
under = PANEL_TOP[(PANEL_TOP[:, 0] > POST[1]) & (PANEL_TOP[:, 0] < foot[0])][::-1]  # the edge from rear to front
door_end, quarter_start = (POST[1], post_top[1][1] + W), (POST[0], post_top[0][1] + W)
quarter_foot = (POST[0], post_belt[0][1] - W)
BANDS = [
    ('front', 'door', band(door_front, foot, front_top)),
    ('top', 'door', band(door_top, front_top, door_end)),
    ('belt', 'door', band(door_belt, panel_top(POST[1]), foot, np.vstack([under[:1], under, under[-1:]]))),
    ('quarter top', 'body', band(quarter_top, quarter_start, top_rear)),
    ('quarter rear', 'body', band(quarter_rear, top_rear, tail)),
    ('quarter belt', 'body', band(quarter_belt, tail, quarter_foot)),
    ('post', 'body', [[quarter_foot, quarter_start], [quarter_start, door_end], [door_end, panel_top(POST[1])],
                      [panel_top(POST[1]), quarter_foot]]),
]

for side, tag in ((1, 'L'), (-1, 'R')):
    for name, part, sides in BANDS:
        fit(None, f'{name} frame {tag}', f'body_door_{tag}' if part == 'door' else 'body', 'black', 'side', sides,
            side=side, pin=(0, 2), tolerance=0.004)
if '--' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--') + 1])
else:
    bpy.ops.wm.save_mainfile()
