"""
Replaces the Kvarn 240's boot lid with a patch of few polygons bent to fit the car's high-resolution source, seats
the wing on it, and saves the file. Run once, after bonnet.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/bootlid.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead. See blender/patch.py for the
method.

The lid lies between its shut lines along the quarters, measured with blender/seams.py (narrower than the lid
convert.py cut: what that one had outside them goes back to the shell), from its straight front edge to ahead of
where it rolls down to the tail. As on the car it is modelled on, it goes on over that bend down to the lamps' tops,
its shut lines with it: a strip on the patch's own rear points, shaped after the source's tail beside the wing's
block and carried straight across the middle.

The source has the Turbo's wing on it, which the 240 GL goes without: for this fit the wing's triangles are taken off
the source, as what lies above the lid's own slope carried on rearwards, and the block between the wing's feet is
left out. The wing's lower edge, the loose part's open one, is then carried straight down under the lid's top, so the
Turbo's wing stands on it.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_point_line

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

FRONT, REAR, HALF = -1.885, -2.42, 0.686  # seen from above, car z and |x|
# The block between the wing's feet, 2 cm and more outside its sides.
BLOCK = [(-0.19, -2.13), (0.19, -2.13), (0.19, -2.45), (-0.19, -2.45)]
# From here back the lid is hidden under the wing; its slope ahead of it is taken from the two places.
AHEAD, UNDER = (-2.05, -2.2), -2.2

co, tris = load(args[0])
full = BVHTree.FromPolygons(co.tolist(), tris.tolist())


def height(x, z):
    return full.ray_cast(Vector((x, -z, 2)), Vector((0, 0, -1)))[0].z


# The lid's height across at UNDER and its slope there, outside the block (its sides' values carried over it).
xs = np.linspace(0.2, 0.7, 26)
at = np.array([height(x, UNDER) for x in xs])
slope = (np.array([height(x, AHEAD[0]) for x in xs]) - at) / (AHEAD[0] - AHEAD[1])
centre = co[tris].mean(axis=1)  # Blender: X = x, Y = -z, Z = y
x, y, z = np.abs(centre[:, 0]), centre[:, 2], -centre[:, 1]
limit = np.interp(x, xs, at) + np.interp(x, xs, slope) * (z - UNDER) + 0.002
wing = (z < UNDER) & (x < 0.72) & (y > limit)
print(f'boot lid: {wing.sum()} of the source\'s triangles taken off as the wing')

fit((co, tris[~wing]), 'boot lid', 'body_bootlid', 'paint', 'top',
    [[(-HALF, FRONT), (HALF, FRONT)], [(HALF, FRONT), (HALF, -2.405), (0.665, REAR)],
     [(0.665, REAR), (-0.665, REAR)], [(-0.665, REAR), (-HALF, -2.405), (-HALF, FRONT)]],
    mirror=True, detail=0.015, without=[BLOCK], whole=True, limit=400)

sides = []  # the strip's two side edges, right and left (Blender x), set below
# Over the bend: from the patch's rear points down to just behind the lamps' tops, on the source seen from behind.
LOW = 0.19  # behind the lamps' frames
BESIDE = 0.24  # nearer the middle than this the source has the wing's block and the notch over the plate
SHARES = (0.2, 0.45, 0.72, 1.0)
LEDGE = 0.04  # the strip's lower edge turns in this far between the lamps, or the plate's recess shows through it
rear_tree = BVHTree.FromPolygons(co.tolist(), tris[~wing].tolist())


def tail(x, y):
    """The source's z at the rear at (x, y)."""
    return -rear_tree.ray_cast(Vector((x, 5, y)), Vector((0, -1, 0)))[0].y


def bend(x, y, z, share):
    """The point `share` of the way from the rim point (x, y, z) down the source to y = LOW, Blender coordinates."""
    at = max(abs(x), BESIDE) * (1 if x >= 0 else -1)
    a, b = Vector((z, y)), Vector((tail(at, LOW), LOW))
    p = a.lerp(b, share)
    if share == 1:
        return Vector((x, -b.x, b.y))
    chord = (b - a).normalized()
    out = Vector((chord.y, -chord.x))  # off the chord, up and rearwards, in (z, y)
    if out.x > 0:
        out = -out
    start, way = p + out * 0.2, -out
    hit = rear_tree.ray_cast(Vector((at, -start.x, start.y)), Vector((0, -way.x, way.y)))[0]
    assert hit, (x, share)
    return Vector((x, hit.y, hit.z))


lid = bpy.data.objects['body_bootlid']
body = bpy.data.objects['body']
# The old mesh over the bend goes: cut the shell along the shut lines and the lamps' tops, and take out what is inside.
for obj in (body, lid):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    done = bm.faces.layers.int['patch']

    def behind(f):
        c = f.calc_center_median()
        return not f[done] and c.y > 2.38 and c.z > 0.15

    for co_, no in (((HALF, 0, 0), (1, 0, 0)), ((-HALF, 0, 0), (1, 0, 0)), ((0, 0, LOW), (0, 0, 1))):
        faces = [f for f in bm.faces if behind(f) and abs(f.calc_center_median().x) < HALF + 0.1]
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(co_), plane_no=Vector(no))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    gone = [f for f in bm.faces if behind(f) and abs(f.calc_center_median().x) < HALF
            and f.calc_center_median().z > LOW and f.calc_center_median().y > 2.405]
    print(f'{obj.name}: {len(gone)} old triangles taken out over the bend')
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    if obj == lid:
        # The patch's rear edge: its open edge's points behind the side edges' ends, from one side to the other.
        rim = {v for e in bm.edges if e.is_boundary for v in e.verts if -v.co.y < -2.403}
        rim = sorted(rim, key=lambda v: v.co.x)
        rows = [rim] + [[bm.verts.new(bend(v.co.x, v.co.z, -v.co.y, share)) for v in rim] for share in SHARES]
        rows.append([bm.verts.new(v.co + Vector((0, -LEDGE, 0))) for v in rows[-1]])
        paint = [m.name for m in lid.data.materials].index('paint')
        for k, (upper, lower) in enumerate(zip(rows, rows[1:])):
            for i in range(len(rim) - 1):
                if k == len(SHARES) and abs(rim[i].co.x + rim[i + 1].co.x) / 2 > 0.34:
                    continue  # the ledge only between the lamps
                f = bm.faces.new([upper[i], upper[i + 1], lower[i + 1], lower[i]])
                f.normal_update()
                # Out of the car is rearwards and up; the ledge is seen from below.
                if (f.normal.z > 0) if k == len(SHARES) else (f.normal.y + f.normal.z < 0):
                    f.normal_flip()
                f.material_index, f.smooth, f[done] = paint, k < len(SHARES), 1
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        sides = [[row[i].co.copy() for row in rows[:len(SHARES) + 1]] for i in (0, len(rim) - 1)]
        print(f'over the bend: {len(rim)} rear points')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.set_sharp_from_angle(angle=0.7)

# The shell's cut edge along the strip's sides lies where the old mesh did: onto the strip's, or a slit shows.
bm = bmesh.new()
bm.from_mesh(body.data)
moved = []
for v in {v for e in bm.edges if e.is_boundary for v in e.verts}:
    if abs(abs(v.co.x) - HALF) < 0.002 and v.co.y > 2.4 and v.co.z > LOW - 0.002:
        side = sides[v.co.x > 0]
        spots = []
        for a, b in zip(side, side[1:]):
            share = min(max(intersect_point_line(v.co, a, b)[1], 0), 1)
            spots.append(a.lerp(b, share))
        spot = min(spots, key=lambda q: (q - v.co).length)
        moved.append((spot - v.co).length)
        v.co = spot
print(f'body: {len(moved)} points of its cut edge onto the lid\'s sides, by up to {max(moved) * 1000:.0f} mm')
bm.to_mesh(body.data)
bm.free()

# The wing: its open edge straight down to 5 mm under the lowest of the lid beneath it.
flat = [list(p.vertices) for p in lid.data.polygons if all(-lid.data.vertices[i].co.y > REAR - 0.001 for i in p.vertices)]
under = BVHTree.FromPolygons([v.co for v in lid.data.vertices], flat)  # the lid's top, not what turns down behind it
obj = bpy.data.objects['wing']
world, local = obj.matrix_world, obj.matrix_world.inverted()
bm = bmesh.new()
bm.from_mesh(obj.data)
edge = {v for e in bm.edges if e.is_boundary for v in e.verts}
bmesh.ops.remove_doubles(bm, verts=list(edge), dist=0.003)  # or one left a little higher shades like a pin
edge = {v for e in bm.edges if e.is_boundary for v in e.verts}
points = {v: world @ v.co for v in edge}
below = [hit.z for p in points.values() for hit in [under.ray_cast(Vector((p.x, p.y, 2)), Vector((0, 0, -1)))[0]] if hit]
floor = min(below) - 0.005
for v, p in points.items():
    v.co = local @ Vector((p.x, p.y, min(p.z, floor)))
print(f'wing: {len(points)} points of its open edge down to y = {floor:.3f}; {len(below)} of them over the lid\'s top')
bm.to_mesh(obj.data)
bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
