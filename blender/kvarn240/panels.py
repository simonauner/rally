"""
Redraws the Kvarn 240's bonnet and front bumper along their outlines, and saves the file. Run once, before
blender/reduce.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/panels.py

blender/bonnet_panel.py cut the bonnet off straight across in front of the cowl; seen from above its rear edge
follows the windscreen's curved base, furthest forward in the middle. convert.py's front bumper started below a strip
of paint under the lamps and stopped short of the wheel arches; it now starts right under the lamps and the grille and
wraps round the corners to the arches' front edges, all black.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import outermost, resplit  # noqa: E402

HALF = 0.723  # the bonnet's shut lines along the wings
BONNET = [(x, 0.726 - 0.17 * (x / HALF) ** 2) for x in (HALF * i / 4 for i in range(-4, 5))] + [(HALF, 2.6), (-HALF, 2.6)]
BUMPER = [(1.40, -0.7), (1.40, -0.035), (2.6, -0.035), (2.6, -0.7)]  # (z, y): ahead of the arches, under the lamps

body = bpy.data.objects['body']
glass = [m.name for m in body.data.materials].index('glass')
bonnet, bumper = bpy.data.objects['body_bonnet'], bpy.data.objects['body_bumper_front']
outside = outermost([body, bonnet, bumper])
resplit(body, bonnet, BONNET, 'top',
        lambda f, c: f.normal.z > 0.3 and c.y > 0.15 and f.material_index != glass and outside(f, c), lambda c: c.z > 0.4)
resplit(body, bumper, BUMPER, 'side', outside, lambda c: c.z > 1.3)
black = [m.name for m in bumper.data.materials].index('black')
for p in bumper.data.polygons:
    p.material_index = black
bpy.ops.wm.save_mainfile()
