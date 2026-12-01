"""
Removes from a car's panels (the 'body' parts) the triangles that can't be seen, and saves the file. Run once per
car, after its panels are in place; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hidden.py [-- <out.blend>]

With <out.blend> the result is saved there instead.

A converted mesh carries what was inside the car, and a panel rebuilt as a patch leaves the old faces deeper than
its reach behind it. A triangle is seen along a straight line that leaves the car from a point on it without
meeting another of the panels' triangles. Both its sides count: the game draws a panel's front in its colour and its
back as the outline's dark. Only the panels hide anything: lamps, mirrors and wings fall off and the wheels turn,
so what is behind those stays. Seven points on each side of the triangle are tried, in a hundred directions from
each; a triangle that sees out along fewer than 1 in 200 of those lines only shows through a crack between two
panels, and goes too.
"""

import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
CRACK = 0.005  # the share of a side's lines that leave the car through a crack at most
PANELS = [o for o in bpy.data.collections['Export'].objects if o.type == 'MESH' and o.name.startswith('body')]

# Directions spread evenly over the sphere (a Fibonacci spiral): half of them leave either side of a triangle.
k = np.arange(200) + 0.5
polar, turn = np.arccos(1 - 2 * k / 200), np.pi * (1 + 5**0.5) * k
WAYS = [Vector(d) for d in np.column_stack([np.cos(turn) * np.sin(polar), np.sin(turn) * np.sin(polar), np.cos(polar)])]

meshes = []
points, faces = [], []
for o in PANELS:
    assert o.matrix_world.is_identity, o.name
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    faces += [[len(points) + v.index for v in f.verts] for f in bm.faces]
    points += [v.co.copy() for v in bm.verts]
    meshes.append((o, bm))
tree = BVHTree.FromPolygons(points, faces)


def seen(face):
    a, b, c = (v.co for v in face.verts)
    middle = (a + b + c) / 3
    spots = [middle] + [middle.lerp(p, 0.8) for p in (a, b, c, (a + b) / 2, (b + c) / 2, (c + a) / 2)]
    for normal in (face.normal, -face.normal):
        ways = [d for d in WAYS if d.dot(normal) > 0.05]
        out, most = 0, CRACK * len(spots) * len(ways)
        for spot in spots:
            start = spot + 0.0005 * normal
            out += sum(tree.ray_cast(start, d)[0] is None for d in ways)
            if out > most:
                return True
    return False


for o, bm in meshes:
    bm.normal_update()
    gone = [f for f in bm.faces if f.calc_area() > 0 and not seen(f)]
    print(f'{o.name}: {len(gone)} of {len(bm.faces)} triangles are not seen')
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(o.data)
    bm.free()
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
