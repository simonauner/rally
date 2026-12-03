"""
Finds what stands proud of a car's cast panels on its source: a handle, a rubbing strip, a mirror, a wiper, a
badge. Run on the file a recipe has built, which holds the panels ('Export') and the source ('Reference').

    blender -b <built.blend> -P blender/cast_proud.py -- <view> <first from> <first to> <second from> <second to>
        <millimetres proud> [left|right] [grid in millimetres]

In the range of the view (blender/patch.py's, the first coordinate and the second), on a grid of 4 mm, it compares
the source's height with the panels' and prints where the source stands more than so many millimetres over them:
how many places, the box they fill, the line through them with its width, and their median height. That is a
bar's place for blender/cast.py's laid(), or the box of a part to measure closer. The car's left side unless
'right'; one side at a time, since what stands proud often differs between them (a wiper).

Narrow the range to one part: two parts in it are reported as one.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from patch import frame  # noqa: E402

view, *numbers = sys.argv[sys.argv.index('--') + 1:]
side = -1 if 'right' in numbers else 1
a0, a1, b0, b1, least, *grid = [float(n) for n in numbers if n not in ('left', 'right')]
step = grid[0] / 1000 if grid else 0.004
view = eval(view) if view.startswith('(') else view
lift, flat, facing = frame(view, side)


def tree_of(objects):
    """The objects' faces, without what a recipe has laid on its panels (their rolled-edge faces): a handle already
    built would hide the source's handle."""
    co, faces = [], []
    for obj in objects:
        lips = obj.data.attributes.get('lip')
        faces += [tuple(i + len(co) for i in f.vertices) for f in obj.data.polygons if not (lips and lips.data[f.index].value)]
        co += [tuple(obj.matrix_world @ v.co) for v in obj.data.vertices]
    return BVHTree.FromPolygons(co, faces)


def heights(tree, uv):
    hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(uv, 3), facing(uv))]
    return np.array([np.nan if x is None else flat(np.array([x]))[1][0] for x in hits])


source = tree_of(bpy.data.collections['Reference'].objects)
panels = tree_of([o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')])
uv = np.array([(u, v) for u in np.arange(a0, a1, step) for v in np.arange(b0, b1, step)])
over = heights(source, uv) - heights(panels, uv)
on = np.nan_to_num(over, nan=0) > least / 1000
if not on.any():
    print(f'nothing stands {least:.0f} mm proud of the panels there')
else:
    at = uv[on]
    middle = at.mean(axis=0)
    _, axes = np.linalg.eigh(np.cov((at - middle).T))
    along, across = (at - middle) @ axes[:, 1], (at - middle) @ axes[:, 0]
    print(f'{on.sum()} places over {least:.0f} mm, in the box {at.min(axis=0).round(3).tolist()} to {at.max(axis=0).round(3).tolist()}; '
          f'a line from {(middle + along.min() * axes[:, 1]).round(3).tolist()} to {(middle + along.max() * axes[:, 1]).round(3).tolist()}, '
          f'{np.ptp(across) * 1000:.0f} mm wide; {np.median(over[on]) * 1000:.0f} mm proud (median), {over[on].max() * 1000:.0f} at most')
