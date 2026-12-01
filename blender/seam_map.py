"""
Draws a map of the seams on a car's high-resolution source in the game model's frame (blender/align_source.py):
where to look with blender/seams.py, and whether a panel has a seam to end on at all.

    blender -b <source.blend> -P blender/seam_map.py -- top -0.9 0.9 0.4 2.0 <out.png> [side]

Views and coordinates as in blender/patch.py: 'top' is car (x, z), 'side' is car (z, y), on the left side (1, the
default) or the right (-1). 'front' and 'rear' are car (x, y) seen from ahead and from behind, both with x to the
right (so the rear is mirrored). round:<half>:<length>:<radius>:<end> is a bumper unrolled round the car's front
(end 1) or rear (end -1), as blender/patch.py's frame() describes it: the distance along the guide line and y. The
four numbers are the first coordinate's range and the second's. The image has the first coordinate to the right and
the second up, 2 mm a pixel, with a line every 0.1 m: red at 0, yellow at every 0.5 m, dotted green between.

It shows the height's short waves (the height less its mean over about a centimetre), grey where the surface is
smooth, darker where it dips and lighter where it stands up, +-4 mm from black to white. A shut line is a thin dark
line; a panel that runs into the next without one has none to put an outline on.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from patch import frame  # noqa: E402

STEP = 0.002
args = sys.argv[sys.argv.index('--') + 1:]
view, out = args[0], args[5]
a0, a1, b0, b1 = map(float, args[1:5])
side = int(args[6]) if len(args) > 6 else 1

me = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices)).data
co = np.empty(len(me.vertices) * 3)
me.vertices.foreach_get('co', co)
tris = np.empty(len(me.polygons) * 3, dtype=np.int64)
me.polygons.foreach_get('vertices', tris)
tree = BVHTree.FromPolygons(co.reshape(-1, 3).tolist(), tris.reshape(-1, 3).tolist())

first, second = np.arange(a0, a1, STEP), np.arange(b0, b1, STEP)
lift, flat, facing = frame(('round', *map(float, view.split(':')[1:])) if ':' in view else view, side)
# Seen from above, the right side is drawn mirrored, with the same coordinates as the left.
at = np.array([((side if view == 'top' else 1) * a, b) for b in second for a in first])
hits = [tree.ray_cast(Vector(p), Vector(-n))[0] for p, n in zip(lift(at, 3), facing(at))]
h = np.array([flat(np.array([p]))[1][0] if p else np.nan for p in hits]).reshape(len(second), len(first))


def blur(a):
    k = np.exp(-0.5 * (np.arange(-8, 9) / 2.5)**2)  # 5 mm
    for axis in (0, 1):
        a = np.apply_along_axis(np.convolve, axis, a, k / k.sum(), mode='same')
    return a


there = ~np.isnan(h)
filled = np.where(there, h, 0)
wave = filled - blur(filled) / np.maximum(blur(there.astype(float)), 1e-9)
grey = np.clip(0.5 + wave / 0.008, 0, 1)
img = np.stack([grey, grey, grey], axis=2)
img[~there] = (0.15, 0.15, 0.3)
for start, n, across in ((a0, len(first), True), (b0, len(second), False)):
    for v in np.arange(np.ceil(start * 10) / 10, start + n * STEP, 0.1):
        k = int(round((v - start) / STEP))
        if k < n:
            strong = abs(v * 2 - round(v * 2)) < 1e-6
            colour = (1, 0.2, 0.2) if abs(v) < 1e-6 else (1, 0.85, 0) if strong else (0.25, 0.6, 0.25)
            dots = slice(None, None, 1 if strong else 3)
            if across:
                img[dots, k] = colour
            else:
                img[k, dots] = colour
image = bpy.data.images.new('map', len(first), len(second))
image.pixels.foreach_set(np.dstack([img, np.ones(img.shape[:2])]).astype(np.float32).ravel())
image.filepath_raw = out
image.file_format = 'PNG'
image.save()
print(f'saved {out}: {len(first)} x {len(second)} pixels')
