"""
Finds where a textured source's colour turns from dark (glass, black plastic) to light (paint, a lens) along lines
of a colour map saved by blender/cast_colours.py: the edge of a window or a lamp where the height shows none.

    blender -b --factory-startup -P blender/cast_colour_edge.py -- <map.png.npy> <a0> <b1> <scale>
        <first|second> <from> <to> <station> [<station> ...] [w=<r>,<g>,<b>]

<a0> <b1> <scale> are the map's first-coordinate start, second-coordinate end and scale, as cast_colours.py
printed them. The coordinate named is searched between <from> and <to> on a line at each station of the other.
For each line it prints every crossing of the level half way between the line's dark and its light, and which way
the colour turns there as the coordinate grows. The colours are weighed 0.3, 0.5, 0.2 into one brightness unless
`w=` gives other weights: `w=1,0,-1` tells red from blue, for an amber lens beside a white one.

A line with no real edge on it still has a darker and a lighter half: read the two levels it prints, and look at
the map before believing a crossing between levels that lie close together.
"""

import sys

import numpy as np

path, a0, b1, scale, search, lo, hi, *stations = sys.argv[sys.argv.index('--') + 1:]
a0, b1, scale, lo, hi = map(float, (a0, b1, scale, lo, hi))
weights = (0.3, 0.5, 0.2)
if stations and stations[-1].startswith('w='):
    weights = tuple(float(x) for x in stations.pop()[2:].split(','))
lum = np.load(path) @ weights
for at in map(float, stations):
    values = np.arange(lo, hi, scale)
    rows, columns = (np.clip(np.round(k).astype(int), 0, n - 1) for k, n in
                     (((b1 - (at if search == 'first' else values)) / scale, lum.shape[0]),
                      (((values if search == 'first' else at) - a0) / scale, lum.shape[1])))
    line = lum[rows, columns]
    line = np.convolve(np.pad(line, 2, mode='edge'), np.ones(5) / 5, mode='valid')
    dark, light = np.percentile(line, 10), np.percentile(line, 90)
    low = line < (dark + light) / 2
    cross = np.nonzero(low[1:] != low[:-1])[0]
    print(f'EDGE at {at:.3f}:', ', '.join(f'{values[i] + scale / 2:.4f} {"to dark" if low[i + 1] else "to light"}' for i in cross),
          f'(dark {dark:.2f}, light {light:.2f})')
