"""
Rebuilds what lies round and behind the Kvarn 240's tail lamps, and saves the file. Run once, after greenhouse.py; the
.blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/tail_corners.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead.

Between the rear quarter's patch and the tail lamp's end the converted mesh was creased: that corner is a patch fitted
to the source (blender/patch.py). Behind the lamps there were many hundreds of triangles nobody sees, most of them from
tail.py, which cut the old corner fine to get it in behind the lamps. They are taken out, and a lamp that has come loose
shows a black panel of a few triangles instead, DEEP behind where the lamp's face was.
"""

import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
# Seen from the side, car (z, y): forwards under the lid's shoulder, down the quarter patch's rear edge (wings.py),
# rearwards above the bumper and up the lamp's end.
CORNER = [[(-2.343, 0.19), (-2.27, 0.19), (-2.188, 0.19)], [(-2.188, 0.19), (-2.188, 0.07), (-2.188, -0.046)],
          [(-2.188, -0.046), (-2.27, -0.046), (-2.343, -0.046)], [(-2.343, -0.046), (-2.343, 0.07), (-2.343, 0.19)]]
# Behind the lamps: from the plate's panel (tail.py's HALF) outwards, |z| beyond, between these heights.
FROM_X, BEHIND, LOW, HIGH = 0.348, 2.343, -0.028, 0.191  # LOW leaves the strip of paint over the bumper
DEEP = 0.022
XS = (FROM_X, 0.48, 0.6, 0.68, 0.73, 0.755)  # the panel's columns, |x|
YS = (LOW, 0.07, HIGH)

source = load(args[0])
lamps = {}
for name, side in (('taillamp_L', 1), ('taillamp_R', -1)):
    obj = bpy.data.objects[name]
    at = obj.matrix_world.translation
    lamps[side] = BVHTree.FromPolygons([v.co + at for v in obj.data.vertices], [list(p.vertices) for p in obj.data.polygons])

removed = 0
for obj in [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body') and 'bumper' not in o.name]:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mark = bm.faces.layers.int.get('patch')
    gone = []
    for f in bm.faces:
        c = f.calc_center_median()  # Blender X = x, Y = -z, Z = y
        if abs(c.x) > FROM_X + 0.002 and c.y > BEHIND and LOW < c.z < HIGH - 0.003 and not (mark and f[mark] and c.z > 0.186):
            gone.append(f)
    removed += len(gone)
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()

for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'tail corner {tag}', 'body', 'paint', 'side', CORNER, side=side, detail=0.015, limit=120)

body = bpy.data.objects['body']
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)
mark = bm.faces.layers.int['patch']
added = 0
for side in (1, -1):
    def spot(x, y):
        """DEEP behind the lamp's face at (|x|, height), seen from behind; at its edge where the ray misses."""
        for dy in (0, 0.006, -0.006, 0.014, -0.014):
            for dx in (0, -0.008, -0.02):
                hit = lamps[side].ray_cast(Vector((side * (x + dx), 5, y + dy)), Vector((0, -1, 0)))[0]
                if hit:
                    return Vector((side * x, hit.y - DEEP, y))
        raise RuntimeError(f'no lamp at x={x} y={y}')

    grid = [[bm.verts.new(spot(x, y)) for x in XS] for y in YS]
    # And out round the corner to the paint's edge at the lamp's end.
    for row, y in zip(grid, YS):
        row.append(bm.verts.new((side * 0.772, BEHIND, y)))
    for low, high in zip(grid, grid[1:]):
        for i in range(len(low) - 1):
            f = bm.faces.new([low[i], low[i + 1], high[i + 1], high[i]])
            f.normal_update()
            if f.normal.y + f.normal.x * side < 0:
                f.normal_flip()
            f.material_index, f[mark] = slots.index('black'), 1
            added += 2
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
bm.to_mesh(body.data)
bm.free()
print(f'behind the tail lamps: {removed} triangles taken out, a panel of {added} put in')
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
