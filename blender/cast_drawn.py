"""
Reads a line a person has drawn on a sheet from blender/cast_map.py, in pure green or pure blue, back into the
view's coordinates: the points to put in the recipe's MEASURED.

    blender -b --factory-startup -P blender/cast_drawn.py -- <drawn.png> <green|blue> <first from> <second to>
        <metres a pixel> line <first|second> <points>
    ... loops [column ...]

The three numbers are the sheet's: its range's first-coordinate start, its second-coordinate end and its scale,
as cast_map.py printed them. 'line' is for an open line that runs along one coordinate: so many points along it,
each the middle of the stroke there. 'loops' is for closed lines (a window's outline): one loop between each two of
the columns given (none: one loop), read round its middle every two degrees and thinned to the points that follow it
within a millimetre; the angles where it found no stroke are printed, since a loop left open (behind a mirror) is
closed straight across there. A loop must be seen whole from its middle.

Keep the drawn copy beside the sheet under another name: the sheet is drawn anew whenever a seam moves.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cast import thinned  # noqa: E402

path, colour, first, second, scale, kind, *rest = sys.argv[sys.argv.index('--') + 1:]
first, second, scale = float(first), float(second), float(scale)
image = bpy.data.images.load(path)
w, h = image.size
px = np.array(image.pixels[:]).reshape(h, w, 4)[::-1]  # row 0 at the top
r, g, b = px[..., 0], px[..., 1], px[..., 2]
mask = (r < 0.2) & (g > 0.75) & (b < 0.2) if colour == 'green' else (r < 0.2) & (g < 0.35) & (b > 0.75)
rows, cols = np.nonzero(mask)
assert mask.any(), f'no pure {colour} in {path}'
print(f'{os.path.basename(path)}: {w} x {h}, {mask.sum()} {colour} pixels in columns {cols.min()}-{cols.max()} and '
      f'rows {rows.min()}-{rows.max()}')
points = np.column_stack([first + cols * scale, second - rows * scale])
if kind == 'line':
    key = points[:, 0 if rest[0] == 'first' else 1]
    line = []
    for k in np.linspace(key.min(), key.max(), int(rest[1])):
        near = np.abs(key - k) <= 1.5 * scale
        if near.any():
            line.append(points[near].mean(axis=0))
    print(', '.join(f'({a:.4f}, {c:.4f})' for a, c in line))
else:
    cuts = [-1] + sorted(int(c) for c in rest) + [w]
    for lo, hi in zip(cuts, cuts[1:]):
        p = points[(cols > lo) & (cols <= hi)]
        if not len(p):
            continue
        middle = (p.min(axis=0) + p.max(axis=0)) / 2
        turn, radius = np.arctan2(p[:, 1] - middle[1], p[:, 0] - middle[0]), np.linalg.norm(p - middle, axis=1)
        ring, gaps = [], []
        for t in np.radians(np.arange(-180, 180, 2)):
            near = np.abs((turn - t + np.pi) % (2 * np.pi) - np.pi) < np.radians(1)
            if near.sum() > 3:
                ring.append(middle + np.median(radius[near]) * np.array([np.cos(t), np.sin(t)]))
            else:
                gaps.append(round(float(np.degrees(t))))
        ring = thinned(np.array(ring), 0.0012)
        print(f'loop in columns {lo + 1}-{hi}: middle {middle.round(3).tolist()}, {len(ring)} points, no stroke at {gaps} degrees')
        print('   ' + ', '.join(f'({a:.4f}, {c:.4f})' for a, c in [*ring, ring[0]]))
