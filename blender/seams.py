"""
Measures where a seam runs (a shut line, a roof's edge seam, the gap behind a bonnet) on a car's high-resolution
source in the game model's frame (blender/align_source.py), to draw a panel's outline for blender/patch.py.

    blender -b <source.blend> -P blender/seams.py -- top x 0.60 0.82 z 0.55 1.70 0.05

Views and coordinates as in blender/patch.py: 'top' is car (x, z), 'side' is car (z, y). The example looks for the
seam's x between 0.60 and 0.82 on every line z = 0.55, 0.60 ... 1.70, on both sides of the car, and prints where it
is and how deep. The seam is the lowest point of the height's short waves: the height every 0.5 mm along the line,
less its mean over 10 mm.

A depth under ~0.3 mm is noise: no seam crosses that line inside the range. Where two seams run side by side only
the deeper is printed, so narrow the range to one of them (blender/seam_map.py shows where they are). Take the
mean of the two sides, since the patches are the same on both; where they differ by a centimetre the source is
lopsided there.
"""

import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

view, search, lo, hi, station, start, end, step = sys.argv[sys.argv.index('--') + 1:]
lo, hi, start, end, step = map(float, (lo, hi, start, end, step))
axes = {'top': 'xz', 'side': 'zy'}[view]
assert {search, station} == set(axes), f'{view} has the coordinates {axes[0]} and {axes[1]}'

me = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices)).data
co = np.empty(len(me.vertices) * 3)
me.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
tris = np.empty(len(me.polygons) * 3, dtype=np.int64)
me.polygons.foreach_get('vertices', tris)
tree = BVHTree.FromPolygons(co.tolist(), tris.reshape(-1, 3).tolist())


def height(p, side):
    """The source's height over 2D points of the view, on the car's left (1) or right (-1); nan where it has none."""
    if view == 'top':  # Blender X = x, Y = -z, Z = y; the right side is the left mirrored
        hits = [tree.ray_cast(Vector((side * x, -z, 3)), Vector((0, 0, -1)))[0] for x, z in p]
        return np.array([h.z if h else np.nan for h in hits])
    hits = [tree.ray_cast(Vector((3 * side, -z, y)), Vector((-side, 0, 0)))[0] for z, y in p]
    return np.array([side * h.x if h else np.nan for h in hits])


along = np.arange(lo, hi, 0.0005)
k = 21  # samples in the mean: 10 mm
for at in np.linspace(start, end, round(abs(end - start) / step) + 1):
    p = np.empty((len(along), 2))
    p[:, axes.index(search)] = along
    p[:, axes.index(station)] = at
    found = []
    for side in (1, -1):
        h = height(p, side)
        wave = (h - np.convolve(np.pad(h, k // 2, mode='edge'), np.ones(k) / k, mode='valid'))[k:-k]
        if np.isnan(wave).all():
            found.append('nothing there')
            continue
        i = int(np.nanargmin(wave))
        found.append(f'{search} = {along[i + k]:.4f} ({-wave[i] * 1000:.1f} mm deep)')
    print(f'{station} = {at:6.3f}: left {found[0]}, right {found[1]}')
