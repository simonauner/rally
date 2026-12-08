"""
Follows a thin dark or light line in a colour map saved by blender/cast_colours.py: a shut line or a moulding
that the textured source draws but whose groove its height hardly shows. (Where the colour turns from one field
to another, a window's edge, use blender/cast_colour_edge.py.)

    blender -b --factory-startup -P blender/cast_colour_line.py -- <map.png.npy> <a0> <b1> <scale> <queries.txt>
    blender -b --factory-startup -P blender/cast_colour_line.py -- --selftest

<a0> <b1> <scale> are the map's first-coordinate start, second-coordinate end and scale, as cast_colours.py
printed them. Each line of the queries' file is one line to follow, as blender/cast_follow.py's are, and '#'
starts a comment:

    <name> <first|second> <from> <to> <start> <end> <step> <window> [dark|light] [<guess>]

    ditch first 0.40 0.56 -1.08 -0.24 0.06 0.01 dark 0.464

looks for the darkest place of the first coordinate between 0.40 and 0.56 on lines from -1.08 to -0.24 of the
second, a point every 6 cm, each within the window (1 cm; 0 for none) of the one before, from `guess` on the
first. For each point it prints the place and its contrast, the line's brightness against the median of what
was searched: a contrast that falls to a fraction of its neighbours' is a place the line was lost. Last come
the points as a list for the recipe's MEASURED.
"""

import sys

import numpy as np


def followed(lum, a0, b1, scale, which, lo, hi, start, end, step, window, kind='dark', guess=None):
    """The line's points and their contrasts: see the module's docstring."""
    def at(a, b):
        column, row = int(round((a - a0) / scale)), int(round((b1 - b) / scale))
        return lum[min(max(row, 0), lum.shape[0] - 1), min(max(column, 0), lum.shape[1] - 1)]

    points, contrasts, last = [], [], guess
    for line in np.linspace(start, end, int(round(abs(end - start) / step)) + 1):
        a, b = (lo, hi) if last is None or window <= 0 else (max(lo, last - window), min(hi, last + window))
        searched = np.arange(a, b + 1e-9, scale)
        # Each place is the mean of 5 pixels along the line, which a speck in the texture does not move.
        values = np.array([np.mean([at(x, line + d * scale) if which == 'first' else at(line + d * scale, x)
                                    for d in (-2, -1, 0, 1, 2)]) for x in searched])
        k = int(values.argmin() if kind == 'dark' else values.argmax())
        last = float(searched[k])
        contrasts.append(abs(float(np.median(values) - values[k])))
        points.append((round(last, 4), round(float(line), 4)) if which == 'first' else (round(float(line), 4), round(last, 4)))
    return points, contrasts


args = sys.argv[sys.argv.index('--') + 1:]
if args == ['--selftest']:
    # A dark line that leans from 0.30 to 0.40 across a light map, 1 mm a pixel, with a second one 5 cm beside it.
    picture = np.ones((200, 600))
    for row in range(200):
        picture[row, 300 + row // 2 - 1:300 + row // 2 + 2] = 0.2
        picture[row, 350 + row // 2] = 0.0
    found, _ = followed(picture, 0.0, 0.2, 0.001, 'first', 0.2, 0.5, 0.19, 0.01, 0.02, 0.01, 'dark', 0.305)
    assert all(abs(x - (0.3 + (0.2 - y) / 2)) < 0.002 for x, y in found), found
    print('selftest: a leaning dark line is followed past a darker one beside it')
else:
    path, a0, b1, scale, queries = args
    picture = np.load(path)
    picture = picture[..., :3].mean(axis=2) if picture.ndim == 3 else picture
    for query in open(queries):
        query = query.split('#')[0].split()
        if not query:
            continue
        found, contrasts = followed(picture, float(a0), float(b1), float(scale), query[1], *map(float, query[2:8]),
                                    query[8] if len(query) > 8 else 'dark', float(query[9]) if len(query) > 9 else None)
        print('##', query[0])
        for (x, y), contrast in zip(found, contrasts):
            print(f'  {x:8.4f} {y:8.4f}  contrast {contrast:.2f}')
        print('  points:', found)
