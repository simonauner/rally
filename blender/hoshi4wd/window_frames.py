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
from outlines import (DOOR_TOP, POST, QUARTER_FOOT, QUARTER_START, TAIL, TOP, TOP_REAR, W, band, corner, door_belt,  # noqa: E402
                      door_edge, door_front, door_top, post_top, quarter_belt, quarter_rear, quarter_top)
from hoshi_patch import fit, rounded  # noqa: E402

front_top = corner(door_front, door_top)
foot = door_edge(TOP[0][0] + W)  # under the door glass's front corner, on the door panel's top edge
edge = rounded(DOOR_TOP)[::-1]  # that edge, from rear to front
under = edge[(edge[:, 0] > POST[1]) & (edge[:, 0] < foot[0])]
door_end = (POST[1], post_top[1][1] + W)
BANDS = [
    ('front', 'door', band(door_front, foot, front_top)),
    ('top', 'door', band(door_top, front_top, door_end)),
    ('belt', 'door', band(door_belt, door_edge(POST[1]), foot, np.vstack([under[:1], under, under[-1:]]))),
    ('quarter top', 'body', band(quarter_top, QUARTER_START, TOP_REAR)),
    ('quarter rear', 'body', band(quarter_rear, TOP_REAR, TAIL)),
    ('quarter belt', 'body', band(quarter_belt, TAIL, QUARTER_FOOT)),
    ('post', 'body', [[QUARTER_FOOT, QUARTER_START], [QUARTER_START, door_end], [door_end, door_edge(POST[1])],
                      [door_edge(POST[1]), QUARTER_FOOT]]),
]

for side, tag in ((1, 'L'), (-1, 'R')):
    for name, part, sides in BANDS:
        fit(None, f'{name} frame {tag}', f'body_door_{tag}' if part == 'door' else 'body', 'black', 'side', sides,
            side=side, pin=(0, 2), tolerance=0.004)
if '--' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--') + 1])
else:
    bpy.ops.wm.save_mainfile()
