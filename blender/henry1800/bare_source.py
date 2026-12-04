"""
Takes the four auxiliary lamps and the block on the front bumper off the Henry 1800's prepared source (smoothed and
in the game's frame, see cast_body.py), and saves it: the car is cast without them, and they hide the grille, the
bumper and the panel under it from every tool that measures the source.

    blender -b <source.blend> -P blender/henry1800/bare_source.py -- <out.blend>

The source is one mesh grown together, so the lamps are told by where they are: seen from the front each is a
disc (LAMPS: |x|, y, radius) that stands 13 to 18 cm ahead of the face behind it, and with the stalks between an
upper and a lower lamp (STALK) and the block on the bumper's middle (BLOCK) everything in those fields further
forward than the face behind (z over the last number) is taken off. Where a lamp stood on the car that leaves a
hole: each is closed with a fan of triangles from the middle of its rim, so that nothing cast or measured there
falls through into the engine bay.
"""

import sys

import bpy
import numpy as np

OUT = sys.argv[sys.argv.index('--') + 1]
LAMPS = [(0.305, 0.178, 0.155, 1.845), (0.305, -0.072, 0.155, 1.845)]
STALK = (0.24, 0.37, -0.02, 0.10, 1.845)  # |x| from and to, y from and to, z over
BLOCK = (0.0, 0.17, -0.11, 0.035, 1.845)
UNDER = (-0.095, 1.79)  # below this y a lower lamp hangs ahead of the panel under the bumper: z over

me = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices)).data
co = np.empty(len(me.vertices) * 3)
me.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
me.calc_loop_triangles()
tris = np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
me.loop_triangles.foreach_get('vertices', tris)
tris = tris.reshape(-1, 3)

x, y, z = np.abs(co[:, 0]), co[:, 2], -co[:, 1]  # the car's: Blender X = x, Y = -z, Z = y
off = np.zeros(len(co), dtype=bool)
for lx, ly, r, ahead in LAMPS:
    off |= ((x - lx)**2 + (y - ly)**2 < r**2) & (z > np.where(y < UNDER[0], UNDER[1], ahead))
for x0, x1, y0, y1, ahead in (STALK, BLOCK):
    off |= (x > x0) & (x < x1) & (y > y0) & (y < y1) & (z > ahead)
gone = off[tris].any(axis=1)

# The holes' rims: the edges between a triangle taken off and one that stays, grouped into rims along their edges.
edges = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), axis=1)
of_gone = np.concatenate([gone] * 3)
kept, cut = (set(map(tuple, edges[m])) for m in (~of_gone, of_gone))
rim = np.array(sorted(kept & cut))
group = np.arange(len(co))
for _ in range(500):
    low = np.minimum(group[rim[:, 0]], group[rim[:, 1]])
    if (group[rim[:, 0]] == low).all() and (group[rim[:, 1]] == low).all():
        break
    np.minimum.at(group, rim[:, 0], low)
    np.minimum.at(group, rim[:, 1], low)
    group = group[group]
caps, middles = [], []
for g in np.unique(group[rim[:, 0]]):
    mine = rim[group[rim[:, 0]] == g]
    middles.append(co[np.unique(mine)].mean(axis=0))
    caps += [(a, b, len(co) + len(middles) - 1) for a, b in mine]
co = np.vstack([co, middles])
tris = np.vstack([tris[~gone], np.array(caps, dtype=tris.dtype).reshape(-1, 3)])
print(f'the lamps: {gone.sum()} triangles taken off, {len(middles)} holes closed with {len(caps)} triangles')

bare = bpy.data.meshes.new('source')
bare.vertices.add(len(co))
bare.vertices.foreach_set('co', co.ravel())
bare.loops.add(len(tris) * 3)
bare.loops.foreach_set('vertex_index', tris.ravel())
bare.polygons.add(len(tris))
bare.polygons.foreach_set('loop_start', np.arange(0, len(tris) * 3, 3))
bare.polygons.foreach_set('loop_total', np.full(len(tris), 3))
bare.update(calc_edges=True)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.context.scene.collection.objects.link(bpy.data.objects.new('source', bare))
bpy.data.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
