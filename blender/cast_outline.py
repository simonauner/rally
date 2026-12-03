"""
Finds the outline of a part that stands free of the body on a car's high-resolution source (a mirror's housing,
a spoiler's blade): where rays in a view meet it, as points round it.

    blender -b --factory-startup -P blender/cast_outline.py -- <source.blend> <view> <first from> <first to>
        <second from> <second to> <height from> <height to> [grid in millimetres]

In the range of the view, on a grid of 4 mm, a place belongs to the part when the source's height there (the mean
of the car's two sides) lies between the two heights given: that tells the part from the body behind it. Printed are
the part's box and middle and its outline, read round the middle every 15 degrees and drawn 2 mm inside, so that
rays cast at the outline's own points still meet the part. Take the heights from blender/cast_sections.py; if the
box touches the range, the range cuts the part.

The part must be seen whole from its middle. What the body hides of it (a mirror's foot) is not in the outline.
"""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cast  # noqa: E402

path, view, a0, a1, b0, b1, low, high, *grid = sys.argv[sys.argv.index('--') + 1:]
a0, a1, b0, b1, low, high = map(float, (a0, a1, b0, b1, low, high))
step = float(grid[0]) / 1000 if grid else 0.004
view = eval(view) if view.startswith('(') else view
source = cast.Source(path)
uv = np.array([(u, v) for u in np.arange(a0, a1, step) for v in np.arange(b0, b1, step)])
h = source.mean_height(view, uv, 1)
part = uv[(h > low) & (h < high)]
assert len(part), 'the source has nothing between those heights in that range'
middle = (part.min(axis=0) + part.max(axis=0)) / 2
print(f'{len(part)} places; box {part.min(axis=0).round(3).tolist()} to {part.max(axis=0).round(3).tolist()}, middle {middle.round(3).tolist()}')
ring = []
for t in np.radians(np.arange(0, 360, 15)):
    way = np.array([np.cos(t), np.sin(t)])
    beside = np.abs((part - middle) @ (-way[1], way[0])) < step
    ring.append(middle + (((part - middle) @ way)[beside].max() - 0.002) * way)
print(', '.join(f'({a:.3f}, {b:.3f})' for a, b in [*ring, ring[0]]))
