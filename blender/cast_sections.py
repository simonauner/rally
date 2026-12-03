"""
Prints sections of a car's high-resolution source: its height in a view along lines, in millimetres. For what a
map (blender/cast_map.py) does not tell: how far a part stands proud, where a surface folds, how wide a frame is,
where a panel ends when its edge is no groove.

    blender -b --factory-startup -P blender/cast_sections.py -- <source.blend> <view> <first|second> <from> <to> <step>
        <other coordinate> [more of them ...] [left|right]

Views as in blender/patch.py, a view with numbers written out in quotes. The example

    ... -- source.blend side second -0.14 0 0.004 -1.0 -0.4 0.4

prints the flank's x every 4 mm of height from y = -0.14 to 0, on the lines z = -1.0, -0.4 and 0.4: a rubbing
strip shows as a step of its height. The heights are the mean of the car's two sides (the lower of the two where
they differ by over 3 mm), as the panels are cast; 'left' or 'right' gives one side alone, to see what only one
side has (a wiper, a filler cap). A dot is a place with no source.
"""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cast  # noqa: E402

source, view, along, start, end, step, *others = sys.argv[sys.argv.index('--') + 1:]
side = {'left': 1, 'right': -1}.get(others[-1]) if others[-1] in ('left', 'right') else None
others = [float(o) for o in (others[:-1] if side else others)]
view = eval(view) if view.startswith('(') else view
source = cast.Source(source)
free = np.arange(float(start), float(end) + (1e-9 if float(step) > 0 else -1e-9), float(step))
print(f'{along:>9}', ' '.join(f'{v * 1000:6.0f}' for v in free))
for other in others:
    uv = np.array([(v, other) if along == 'first' else (other, v) for v in free])
    h = source.height(view, uv, side) if side else source.mean_height(view, uv, 1)
    print(f'{other:9.4f}', ' '.join('     .' if np.isnan(x) else f'{x * 1000:6.0f}' for x in h))
