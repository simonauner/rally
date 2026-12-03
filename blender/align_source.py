"""
Moves a car's high-resolution source (a .blend with one mesh, as Meshy exports it or as blender/smooth_panels.py
leaves it: front towards -X, up +Z, any size) into the frame of the game model converted from it, and saves it.

    blender -b <source.blend> -P blender/align_source.py -- blender/<carId>/<carId>.blend <out.blend> [s tx ty tz [set]]

[s tx ty tz] is a starting scale and shift, for a model whose extremes differ from the source's (a part left off),
so that the guess from them lands too far off for the fit to find its way. With `set` after them nothing is fitted:
the source is turned, scaled and shifted by exactly those numbers, for a source of another generation than the game
model (or a car with none), whose frame is set by hand from its wheels. The distance to the game model is still
printed, as a measure of how much the car changes.

The game model's painted and glazed vertices lie on the source's surface, so the scale and the shift are fitted to
them: nearest points, least squares, a few rounds. The source is only turned a quarter (never tilted or mirrored).
"""

import sys

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

game, out, *start = sys.argv[sys.argv.index('--') + 1:]
SET = start[-1:] == ['set']
start = start[:4]
me = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices)).data
h = np.empty(len(me.vertices) * 3)
me.vertices.foreach_get('co', h)
h = h.reshape(-1, 3)
h = np.stack([-h[:, 1], h[:, 0], h[:, 2]], axis=1)  # turned: the front towards -Y, the left towards +X
me.calc_loop_triangles()
tris = np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
me.loop_triangles.foreach_get('vertices', tris)
tree = BVHTree.FromPolygons(h.tolist(), tris.reshape(-1, 3).tolist())

with bpy.data.libraries.load(game) as (src, dst):
    dst.objects = [n for n in src.objects if n.startswith('body')]
g = []
for o in dst.objects:
    skin = {i for i, m in enumerate(o.data.materials) if m.name in ('paint', 'glass')}
    used = sorted({v for p in o.data.polygons if p.material_index in skin for v in p.vertices})
    g += [o.matrix_world @ o.data.vertices[i].co for i in used]
g = np.array(g)
bpy.data.batch_remove(dst.objects)  # or the game model's parts and materials are saved with the source
bpy.data.orphans_purge(do_recursive=True)

# Start from the lengths, the noses and the roofs (the source's lowest point is a tyre, which g leaves out), then
# fit g = s * h + t to the nearest points.
s = np.ptp(g[:, 1]) / np.ptp(h[:, 1])
t = np.array([0, g[:, 1].min() - s * h[:, 1].min(), g[:, 2].max() - s * h[:, 2].max()])
if start:
    s, t = float(start[0]), np.array([float(x) for x in start[1:]])
for _ in range(1 if SET else 8):
    hits = [tree.find_nearest(p) for p in ((g - t) / s).tolist()]
    q = np.array([x[0] for x in hits])
    d = np.array([x[3] for x in hits]) * s
    if SET:
        break
    keep = d < np.percentile(d, 90)  # parts the game model reshaped don't count
    qm, gm = q[keep].mean(axis=0), g[keep].mean(axis=0)
    s = ((q[keep] - qm) * (g[keep] - gm)).sum() / ((q[keep] - qm)**2).sum()
    t = gm - s * qm
print(f'scale {s:.4f}, shift {t.round(4)}, the game model is {np.median(d) * 1000:.1f} mm from the source '
      f'(median; 90 % within {np.percentile(d, 90) * 1000:.1f} mm)')
assert SET or np.median(d) < 0.005, 'the game model does not lie on this source'
me.vertices.foreach_set('co', (h * s + t).ravel())
me.update()
bpy.ops.wm.save_as_mainfile(filepath=out)
