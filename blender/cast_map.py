"""
Draws a map of a car's high-resolution source in any of blender/patch.py's views, with seams of the car's recipe
drawn over it: to find where a seam runs and read its points off, to check the seams a recipe has, and as a sheet
for a person to draw a line on (blender/cast_drawn.py reads the drawing back).

    blender -b --factory-startup -P blender/cast_map.py -- <recipe.py> <source.blend> <out.png> <view>
        <first from> <first to> <second from> <second to> <metres a pixel> [seam ...]

<view> is a view's name ('side', 'top', 'front', 'rear'), a view written out in quotes ("('round', 0.47, 1.5, 0.25, 1)")
or the name the recipe gives one (WING_VIEW). The range is in the view's two coordinates, the first to the right and
the second up; half a millimetre a pixel shows a seam 0.2 mm deep. The seams are names in the recipe's MEASURED or
WITHOUT, or 'all' for every seam measured in this view; with none the map is bare.

The map is the height's short waves (blender/cast.py's sheet()): a shut line is a thin dark line, a brink a
white line beside a dark one, and where the source has nothing it is blue. A pixel's place is printed, to turn what
is read off the picture into coordinates.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cast  # noqa: E402

recipe, source, out, view, *rest = sys.argv[sys.argv.index('--') + 1:]
names = cast.recipe(recipe)
view = names[view] if view in names else eval(view) if view.startswith('(') else view
bounds, scale = tuple(map(float, rest[:4])), float(rest[4])
measured = {**names['MEASURED'], **names.get('WITHOUT', {})}
wanted = [n for n, line in measured.items() if line[0] == view] if rest[5:] == ['all'] else rest[5:]
source = cast.Source(source)
seams = {n: cast.seam(source, measured[n][0], measured[n][1], corners=len(measured[n]) > 2) for n in wanted}
cast.sheet(source, view, bounds, measured, seams, out, scale=scale)
print(f'{out}: column c is the first coordinate {bounds[0]} + c * {scale}, row r from the top is the second '
      f'{bounds[3]} - r * {scale}')
