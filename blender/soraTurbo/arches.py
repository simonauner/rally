"""
Rebuilds the lips of the Sora 2.0 Turbo's wheel arches, and saves the file. Run once, after panels.py and
underbody.py and before blender/reduce.py; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/arches.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. Between the wings' and bumpers' patches and each arch's opening the old mesh was
left as a lumpy ring, a tenth of the car's triangles. It is cut along a circle round the wheel's middle and taken
out, and in its place goes a band swept round the arch: from 2 mm under the surface outside the circle (under a
patch's edge, where there is one) in to the opening's edge, and from there a wall in to the wheel house's rim
(underbody.py). The opening is the source's, measured along lines out from the wheel's middle, where its side
begins outside the tyre; it is not a circle, wider at its lower ends. The faces go into the shell 'body' and are
marked as patches, which blender/reduce.py leaves alone.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402
from patch import load  # noqa: E402

# The wheels' middles (z, y) and the radii the wings' patches end at over the arches (panels.py's ARCHES), the
# wheel house's rim and its inner radius (underbody.py's HOUSE_RIM and RIM_INNER), and the tyre's radius.
ARCHES = ((1.083, -0.153, 0.385), (-1.442, -0.153, 0.40))
RIM, RIM_INNER, TYRE = 0.84, 0.34, 0.333
INSIDE = 0.78  # what lies further out than this inside the circle is the old lip, its wall behind the new one too
OVER, UNDER = 0.012, 0.002  # the band begins this far outside the patches' radius, this far under the surface
STEPS, REACH = 24, 125  # round the arch, and how far down either side of its top, in degrees

args = sys.argv[sys.argv.index('--') + 1:]
co, tris = load(args[0])
source = BVHTree.FromPolygons(co.tolist(), tris.tolist())
shell = [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]
whole = bmesh.new()
for o in shell:
    whole.from_mesh(o.data)
model = BVHTree.FromBMesh(whole)


def side_of(tree, x, z, y):
    """How far out a mesh's side is at (z, y), seen from that side; nan where it has none."""
    hit = tree.ray_cast(Vector((3 * x, -z, y)), Vector((-x, 0, 0)))[0]
    return abs(hit.x) if hit else math.nan


def surface_at(x, z, y):
    """The model's side at (z, y), or the source's where the model has a hole there (a gap between old strips)."""
    ours, theirs = side_of(model, x, z, y), side_of(source, x, z, y)
    return theirs if math.isnan(ours) or ours < theirs - 0.03 else ours


def even(values):
    """A closed run of values evened out over three neighbours, nan left out."""
    v = np.array(values, float)
    padded = np.concatenate([v[:1], v, v[-1:]])
    return np.nanmean(np.stack([padded[:-2], padded[1:-1], padded[2:]]), axis=0)


bands = []  # per arch and side: the cut's polygon (z, y) and the band's rows of points (car coordinates)
for zc, yc, radius in ARCHES:
    outer = radius + OVER
    for x in (1, -1):
        turn = [math.radians(90 - REACH + 2 * REACH * k / STEPS) for k in range(STEPS + 1)]
        # Only as far down as the car has a side to end on.
        turn = [a for a in turn if not math.isnan(surface_at(x, zc + outer * math.cos(a), yc + outer * math.sin(a)))]
        opening, edge = [], []
        for a in turn:
            # Going in from the band's outer edge, the opening is where the side falls away by 5 cm or more.
            surface = surface_at(x, zc + outer * math.cos(a), yc + outer * math.sin(a))
            r = outer
            while r > max(RIM_INNER, TYRE + 0.004):
                here = side_of(source, x, zc + (r - 0.002) * math.cos(a), yc + (r - 0.002) * math.sin(a))
                if math.isnan(here) or here < surface - 0.05:
                    break
                r -= 0.002
            opening.append(min(r + 0.002, outer - 0.008))
            edge.append(side_of(source, x, zc + (opening[-1] + 0.004) * math.cos(a), yc + (opening[-1] + 0.004) * math.sin(a)))
        opening, edge = even(opening), even(edge)
        rows = []
        for a, r, far in zip(turn, opening, edge):
            surface = surface_at(x, zc + outer * math.cos(a), yc + outer * math.sin(a))
            far = surface if math.isnan(far) else far
            rows.append([(x * (surface - UNDER), yc + outer * math.sin(a), zc + outer * math.cos(a)),
                         (x * far, yc + r * math.sin(a), zc + r * math.cos(a)),
                         (x * RIM, yc + r * math.sin(a), zc + r * math.cos(a))])
        inner = outer - 0.004  # the cut, so the band's outer edge lies under what is left
        circle = [(zc + inner * math.cos(a), yc + inner * math.sin(a)) for a in turn]
        bands.append((x, circle + [(zc, yc)], rows))
        print(f'arch at z = {zc}, side {x}: opening {min(opening) * 1000:.0f} to {max(opening) * 1000:.0f} mm from the '
              f"wheel's middle, over {math.degrees(turn[-1] - turn[0]):.0f} degrees")
whole.free()

old = 0
for obj in shell:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mark = bm.faces.layers.int.get('patch')
    for x, poly, _ in bands:
        def pick(f, c, x=x, poly=poly):
            return not (mark and f[mark]) and c.x * x > INSIDE and abs(c.z - poly[-1][0]) < 0.5
        cut(bm, poly, 'side', pick, slack=0.001)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        gone = [f for f in bm.faces if pick(f, to_car(f.calc_center_median()))
                and inside(poly, (to_car(f.calc_center_median()).z, to_car(f.calc_center_median()).y))]
        old += len(gone)
        bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    if obj.name == 'body':
        mark = mark or bm.faces.layers.int.new('patch')
        paint = [m.name for m in obj.data.materials].index('paint')
        before = len(bm.faces)
        for x, poly, rows in bands:
            points = [[bm.verts.new(Vector((p[0], -p[2], p[1]))) for p in row] for row in rows]
            for a, b in zip(points, points[1:]):
                # The band faces out of the car, its wall faces the wheel's middle.
                for k, away in ((0, Vector((0, a[0].co.y, a[0].co.z))), (1, Vector((a[1].co.x, 2 * a[1].co.y + poly[-1][0], 2 * a[1].co.z - poly[-1][1])))):
                    face = bm.faces.new([a[k], b[k], b[k + 1], a[k + 1]])
                    face.normal_update()
                    if face.normal.dot(face.calc_center_median() - away) < 0:
                        face.normal_flip()
                    face.material_index = paint
                    face.smooth = True
                    face[mark] = 1
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        new = len(bm.faces) - before
    bm.to_mesh(obj.data)
    bm.free()
print(f'arches: {old} triangles replaced by {new}')
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
