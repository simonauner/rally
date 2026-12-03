"""
Follows faint seams on a car's high-resolution source, several in one run and in any of blender/patch.py's views.
Like blender/seams.py it looks for the lowest point of the height's short waves along lines across a seam, but on
the mean of the car's two sides (as the panels are cast) and averaged 1.5 cm along the seam, which lifts a groove
of 0.1 mm out of the noise. Use it where seams.py's depths are under 0.3 mm or jump from line to line, for a seam
on the front or rear face or round a corner (which seams.py does not take), and for an edge that is no groove.

    blender -b --factory-startup -P blender/cast_follow.py -- <source.blend> <queries.txt>

Each line of the queries' file is one seam, and '#' starts a comment:

    <name> <view> <first|second> <from> <to> <start> <end> <step> [<window>|-] [<kind>] [<guess>]

    front_bumper_brink ('round',0.63,1.84,0.075,1) second -0.12 -0.055 0.02 1.0 0.07 0.008 drop -0.09

looks for the seam's second coordinate between -0.12 and -0.055 on lines from 0.02 to 1.0 of the view's first
coordinate, and prints a point every 7 cm. A view with numbers is written without spaces. With a window (here
8 mm) the seam is followed: on each line it is looked for only within that distance of where it was on the line
before, from `guess` on the first line if one is given. That holds on to one of two seams that run side by side.

Kinds: 'groove' (the default) and 'ridge' are the lowest and the highest point of the short waves; 'drop' and
'rise' the place where the height falls or rises fastest along the searched coordinate (a brink: put the seam 4 to
5 mm back from it, on the panel); 'slope45' the place where it falls a millimetre a millimetre (where a rounded
shoulder turns down).

For each point it prints the place and the signal there in millimetres (a groove's depth, a brink's fall over
4 mm), and last the points as a list for the recipe's MEASURED. A signal that drops to a tenth of its neighbours'
is a place the seam was lost: look at a map (blender/cast_map.py) before using the point.
"""

import ast
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cast  # noqa: E402

WAVE, FINE, ROW, ALONG = 21, 0.0005, 0.002, 0.015  # samples in a short wave; between samples; between lines; the mean along the seam

path, queries = sys.argv[sys.argv.index('--') + 1:]
source = cast.Source(path)


def evened(rows, kernel):
    """Each row's running mean under a kernel, the row carried on past its ends."""
    return np.array([np.convolve(np.pad(r, len(kernel) // 2, mode='edge'), kernel, mode='valid') for r in rows])


for line in open(queries):
    query = line.split('#')[0].split()
    if not query:
        continue
    name, view, search = query[:3]
    lo, hi, start, end, step = map(float, query[3:8])
    window = float(query[8]) if len(query) > 8 and query[8] != '-' else None
    kind = query[9] if len(query) > 9 else 'groove'
    last = float(query[10]) if len(query) > 10 else None
    view = ast.literal_eval(view) if view.startswith('(') else view
    across = np.arange(lo, hi, FINE)
    stations = np.linspace(start, end, round(abs(end - start) / ROW) + 1)
    grid = np.empty((len(stations), len(across), 2))
    grid[:, :, 0 if search == 'first' else 1] = across[None, :]
    grid[:, :, 1 if search == 'first' else 0] = stations[:, None]
    height = source.mean_height(view, grid.reshape(-1, 2)).reshape(len(stations), -1)
    height = np.where(np.isnan(height), np.nanmedian(height), height)
    if kind in ('groove', 'ridge'):
        signal = height - evened(height, np.ones(WAVE) / WAVE)
        signal = signal if kind == 'groove' else -signal
    else:
        fall = np.zeros_like(height)
        fall[:, 4:-4] = height[:, 8:] - height[:, :-8]
        signal = {'drop': fall, 'rise': -fall, 'slope45': np.abs(fall / (8 * FINE) + 1)}[kind]
    reach = int(3 * ALONG / ROW)
    bell = np.exp(-0.5 * (np.arange(-reach, reach + 1) / (ALONG / ROW)) ** 2)
    signal = evened(signal.T, bell / bell.sum()).T
    signal[:, :WAVE] = signal[:, -WAVE:] = np.inf  # a wave is not whole at the range's ends
    print(f'## {name} {view} {kind}')
    points, every = [], max(1, round(abs(step) / ROW))
    for i, station in enumerate(stations):
        row = signal[i].copy()
        if window and last is not None:
            row[np.abs(across - last) > window] = np.inf
        j = int(np.argmin(row))
        last = across[j]
        if i % every == 0:
            print(f'  at {station:7.3f}: {last:8.4f}  signal {-signal[i, j] * 1000:5.2f} mm')
            point = (round(float(last), 4), round(float(station), 4))
            points.append(point if search == 'first' else point[::-1])
    print('  points:', points)
