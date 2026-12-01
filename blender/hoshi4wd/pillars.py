"""
Replaces the Hoshi 2.0 4WD's A-pillars, the hatch's painted frame beside the rear screen and the C-pillars' feet
with patches of few polygons bent to fit the car's high-resolution source, and saves the file. Run once, after
floor.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/pillars.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

All three are drawn from above, as car (x, z) on the left side:

- The hatch's frame, from the rear screen's edge (as glass.py has it) out to the hatch's shut line, which the source
  has as a groove along the quarter window's upper edge and on along the shoulder. Between z = -1.1 and -1.35 the
  groove is too faint to measure and the line is drawn straight through. It ends where the spoiler's foot begins.
- The C-pillar's foot, the lens between that shut line, the quarter window's frame and the quarter panel's upper
  edge (its vertices, read out of the model, 2 mm short: a patch that laps over the quarter panel trims it, and its
  large triangles show the cut). Behind the lens a strip a centimetre or two wide is left along the shoulder,
  between the shut line and the quarter panel, whose upper edge stands a little proud there.
- The A-pillar's painted lower half, between the windscreen's edge and the door, both read off the model. Higher
  up the door window's frame reaches the windscreen, and at its foot the pillar meets the mirror, the wing and the
  cowl; both stay as they were.

The roof's edges above the side windows are 2 cm wide and lie on the source already; they stay too.
"""

import os
import sys

import bpy

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

SCREEN = [(0.53, -0.9875), (0.548, -1.0), (0.562, -1.176), (0.57, -1.398), (0.578, -1.605), (0.585, -1.78),
          (0.56, -1.9)]
SEAM = [(0.607, -1.0), (0.619, -1.05), (0.628, -1.1), (0.638, -1.2), (0.649, -1.3), (0.66, -1.4), (0.67, -1.45),
        (0.6775, -1.5), (0.69, -1.55), (0.695, -1.6), (0.695, -1.7), (0.6875, -1.75), (0.68, -1.8), (0.6725, -1.85),
        (0.665, -1.9)]
HATCH_FRAME = [SCREEN, [SCREEN[-1], SEAM[-1]], SEAM[::-1], [SEAM[0], SCREEN[0]]]

FOOT_END = (0.6945, -1.59)
C_FOOT = [
    SEAM[2:9] + [FOOT_END],
    [FOOT_END, (0.699, -1.59)],
    [(0.699, -1.59), (0.707, -1.549), (0.715, -1.507), (0.727, -1.45), (0.733, -1.42), (0.745, -1.38), (0.751, -1.34),
     (0.757, -1.3), (0.735, -1.283), (0.697, -1.25), (0.6595, -1.15), (0.637, -1.1)],
    [(0.637, -1.1), SEAM[2]],
]

A_PILLAR = [
    [(0.6247, 0.15), (0.7075, 0.47)],
    [(0.7075, 0.47), (0.772, 0.47)],
    [(0.772, 0.47), (0.773, 0.45), (0.763, 0.4), (0.723, 0.3), (0.693, 0.2), (0.653, 0.15)],
    [(0.653, 0.15), (0.6247, 0.15)],
]

source = load(args[0])
for tag, sign in (('L', 1), ('R', -1)):
    for name, part, outline in (('hatch frame', 'body_bootlid', HATCH_FRAME), ('C-pillar foot', 'body', C_FOOT),
                                ('A-pillar', 'body', A_PILLAR)):
        fit(source, f'{name} {tag}', part, 'paint', 'top', [[(sign * x, z) for x, z in line] for line in outline],
            detail=0.015, thin=True, reach=0.02, tolerance=0.003)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
