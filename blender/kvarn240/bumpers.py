"""
Replaces the Kvarn 240's bumpers with new ones of few polygons shaped after the car's high-resolution source, and
saves the file. Run once, after tail.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/bumpers.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead.

A bumper is nearly one section swept round the car's end, so the converted mesh's thousands of crumpled triangles are
all taken out and a coarse grid is swept instead: its rows at the heights where the source's section turns, its
columns round the corner to the wheel arch, each point where a ray from outside meets the source. The directions are
those of blender/patch.py's view unrolled round the car's end. Its top, bottom and ends are turned in a few
centimetres, so no gap shows against the body. The beam and the lip or valance under it are swept apart, as the lower
one ends sooner. The front one ends along the line between its plastic and the front wing, whose lower corner behind
it is a patch fitted to the source (blender/patch.py). The rear one has the exhaust's cut-out in its lower left corner, open below, and in it the silencer with the tail
pipe out of its end, and under them a rounded box closes the underside.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, frame, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

IN = 0.05  # how far the edges turn in
ARCH = (-0.2545, 0.368)  # the axles' height, and the radius round them that the bumpers' ends stay outside
BUMPERS = {
    'body_bumper_front': {
        # The unrolled view's guide: half its straight part, its |z|, its corner's radius, and the car's end.
        'round': (0.68, 1.86, 0.1, 1),
        # The heights, from the top: the shelf, the step out to the beam, the beam, the gap under it and the lip.
        'rows': (-0.04, -0.06, -0.083, -0.097, -0.15, -0.215, -0.231, -0.247, -0.3, -0.34, -0.366),
        # Distances along the guide from the car's middle: straight, then round the corner and on towards the arch.
        'columns': (0.0, 0.22, 0.45, 0.6, 0.68, 0.72, 0.76, 0.8, 0.84, 0.93, 1.03),
        # Where each height ends on the side, (y, car z): the line between the black plastic and the front wing, down in
        # a bow behind the beam and then forwards along the lip's lower edge.
        'ends': ((-0.04, 1.475), (-0.06, 1.475), (-0.102, 1.467), (-0.146, 1.47), (-0.19, 1.48), (-0.22, 1.502),
                 (-0.246, 1.528), (-0.272, 1.542), (-0.294, 1.562), (-0.34, 1.691), (-0.366, 1.76)),
        'low': -0.22, 'cut': None,
        'deep': 0.32,  # how far inside the guide the source may lie: further is a ray that has gone past its end
    },
    'body_bumper_rear': {
        'round': (0.68, 2.45, 0.1, -1),
        'rows': (-0.04, -0.06, -0.083, -0.097, -0.15, -0.168, -0.21, -0.232, -0.285, -0.345),
        # With the exhaust's cut-out's edges among them.
        'columns': (0.0, 0.22, 0.43, 0.545, 0.66, 0.68, 0.72, 0.76, 0.8, 0.84, 0.93),
        'axle': -1.404, 'end': -2.075,
        'low': -0.22, 'low_ends': ((-0.232, 0.84), (-0.345, 0.76)),
        # The exhaust's cut-out: its sides (car x, both among the columns), its top (among the rows), the depth of its
        # back wall (|z|) and the height its walls go down to: below that it is open.
        'cut': ((0.43, 0.66), -0.168, 2.295, -0.214),
        'deep': 0.36,  # the valance slopes far in under the car
    },
}

co, tris = load(args[0])
tree = BVHTree.FromPolygons(co.tolist(), tris.tolist())

for name, b in BUMPERS.items():
    half, length, radius, end = b['round']
    lift, flat, facing = frame(('round', half, length, radius, end))
    axle_y, reach = ARCH
    # Along the guide, the corner ends a quarter turn on from `half`, at |z| = length - radius.
    turned = half + radius * np.pi / 2

    def stop(y):
        """How far along the guide the row at height y goes."""
        if 'ends' in b:
            heights, zs = zip(*b['ends'][::-1])
            z = np.interp(y, heights, zs)
        elif y < b['low']:
            return np.interp(-y, [-h for h, _ in b['low_ends']], [d for _, d in b['low_ends']])
        else:
            across = np.sqrt(max(reach**2 - (y - axle_y)**2, 0))
            z = abs(b['end'])
            if end > 0:
                z = max(z, b['axle'] + across)  # the front arch bulges forwards into the bumper's end
        return turned + (length - radius) - z

    def point(s, y):
        """The source seen from outside at the distance s along the guide and the height y, in Blender's coordinates."""
        uv = np.array([[s, y]])
        out = Vector(facing(uv)[0])
        p = Vector(lift(uv, 0.0)[0])
        hit = tree.ray_cast(p + out * 0.4, -out, 0.9)[0]
        if hit is None or (hit - p).dot(out) < -b['deep']:  # past the source's end here, or deep inside past it
            assert abs(s) > 0.4, (name, s, y)  # the lip's lowest rows end before the bumper does
            return point(s - np.sign(s) * 0.02, y)
        return hit

    obj = bpy.data.objects[name]
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    old = len(obj.data.loop_triangles) or sum(len(p.vertices) - 2 for p in obj.data.polygons)
    def inward(p, by=IN):
        """A point turned in from the outline, towards the car's middle."""
        way = Vector((-p.x, -(p.y - np.sign(p.y) * (length - 0.4)), 0))
        return p + way.normalized() * by

    black = slots.index('black')
    cut = b['cut']

    def sweep(rows, ends, top):
        """A grid through the rows, each as far along the guide as `ends` says, turned in below and at both ends,
        and above if `top`."""
        grid, heights = [], list(rows)
        for y in rows:
            last = ends(y)
            # The same number of columns in every row: those past a row's end gather there.
            half_row = [min(s, last) for s in b['columns']] + [last]
            grid.append([point(s, y) for s in [-s for s in half_row[:0:-1]] + half_row])
        along = [-s for s in b['columns'][:0:-1]] + list(b['columns'])  # each column's place, but for the ends
        along = [-9] + [-9] + along + [9] + [9]
        grid += [[inward(p) for p in grid[-1]]]
        heights.append(heights[-1])
        if top:
            grid = [[inward(p) for p in grid[0]]] + grid
            heights.insert(0, heights[0])
        grid = [[inward(row[0])] + row + [inward(row[-1])] for row in grid]
        verts = [[bm.verts.new(p) for p in row] for row in grid]
        for upper, lower, y in zip(verts, verts[1:], heights[1:]):
            for i in range(len(upper) - 1):
                middle = (along[i] + along[i + 1]) / 2
                # The exhaust's cut-out in the beam; the valance under it ends at the cut-out's inner side.
                if cut and y < cut[1] and cut[0][0] < middle and (middle < cut[0][1] or not top):
                    continue
                corners = []  # columns gathered at a row's end make quads with two corners in one place
                for v in (upper[i], upper[i + 1], lower[i + 1], lower[i]):
                    if all((v.co - u.co).length > 1e-4 for u in corners):
                        corners.append(v)
                if len(corners) > 2:
                    f = bm.faces.new(corners)
                    f.material_index, f.smooth = black, True

    # The beam, and under it the lip or valance, which ends sooner: each swept for itself, so each has its own end.
    sweep([y for y in b['rows'] if y > b['low']], stop, True)
    sweep([y for y in b['rows'] if y > b['low']][-1:] + [y for y in b['rows'] if y < b['low']], stop, False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    # All the faces one way, and that way out: the middle of the beam faces the car's end.
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    beam = min(bm.faces, key=lambda f: (f.calc_center_median() - Vector((0, -end * 3, -0.12))).length)
    if beam.normal.y * -end < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    if cut:
        # The cut-out's pocket: from its edges in the bumper straight in to a back wall; open below.
        (left, right), top, back, low = cut
        under = [r for r in b['rows'] if r > b['low']][-1]  # the beam's lowest row

        def mouth(x):
            """A side of the pocket's mouth, from below up: under the beam, the beam's lower edge and the cut's top."""
            edge = point(x, under)
            return [Vector((edge.x, edge.y, low)), edge, point(x, top)]

        rim = mouth(left) + [point((left + right) / 2, top)] + mouth(right)[::-1]
        front = [bm.verts.new(p) for p in rim]
        deep = [bm.verts.new((p.x, -end * back, p.z)) for p in rim]
        pocket = [bm.faces.new([front[i], front[i + 1], deep[i + 1], deep[i]]) for i in range(len(rim) - 1)]
        pocket.append(bm.faces.new(deep))
        inside = Vector(((left + right) / 2, -end * (back + 0.1), (top + low) / 2))
        for f in pocket:
            f.normal_update()
            if f.normal.dot(inside - f.calc_center_median()) < 0:
                f.normal_flip()
            f.material_index = black
        bmesh.ops.triangulate(bm, faces=pocket)
    patch = bm.faces.layers.int.new('patch')
    for f in bm.faces:
        f[patch] = 1
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    obj.data.set_sharp_from_angle(angle=0.6)
    print(f'{name}: {old} triangles replaced by {len(obj.data.polygons)}')

# The exhaust under the rear bumper's cut-out, as the source has it: the rear silencer, a cylinder along the car whose
# lower half shows, part of the shell; and out of its end the tail pipe, the loose part 'exhaust'.
SILENCER = (0.5, -0.172, 0.068, 2.3, 2.49)  # car x, y, radius and |z| from and to
PIPE = (0.518, -0.202, 0.028, 0.021, 2.47, 2.535, 0.05)  # car x, y, radius, bore, |z| from and to, the bore's depth
SIDES = 14


def ring(x, y, radius, z):
    """Points round an axis along the car at |z| behind its middle, in Blender's coordinates."""
    return [Vector((x + radius * np.cos(a), z, y + radius * np.sin(a))) for a in np.arange(SIDES) * 2 * np.pi / SIDES]


def tube(bm, rings, slots_, patch, origin=Vector()):
    """Joins each ring to the next in that step's colour; a ring of one point closes the tube. Faces look out of
    the solid, which lies to the same side all along the way from the first ring to the last."""
    verts = [[bm.verts.new(p - origin) for p in r] for r, _ in rings]
    for (a, b), (_, colour) in zip(zip(verts, verts[1:]), rings[1:]):
        for i in range(SIDES):
            corners = [b[i % len(b)], b[(i + 1) % len(b)], a[(i + 1) % len(a)], a[i % len(a)]]
            f = bm.faces.new(list(dict.fromkeys(corners)))
            f.material_index, f.smooth = slots_.index(colour), False
            f[patch] = 1


body = bpy.data.objects['body']
slots = slots_body = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)
patch = bm.faces.layers.int['patch']
x, y, radius, z0, z1 = SILENCER
tube(bm, [([Vector((x, z0, y))], 'dark'), (ring(x, y, radius, z0), 'dark'), (ring(x, y, radius, z1), 'dark'),
          (ring(x, y, radius - 0.012, z1), 'dark'), ([Vector((x, z1 - 0.008, y))], 'black')], slots, patch)
bm.to_mesh(body.data)
bm.free()

# Under the cut-out the underside is closed by a rounded box, as on the source: from the pocket's back wall down, round
# and in under the car. Its sections along the car, (|z|, y) from the top, at these |x|, measured on the source; the
# outermost one rises towards the wheel.
TOP = -0.212
BOX = {
    0.28: ((2.4, TOP), (2.377, -0.245), (2.326, -0.27), (2.258, -0.3), (2.19, -0.325), (2.12, -0.343), (2.02, -0.346),
           (1.92, -0.34)),
    0.43: ((2.295, TOP), (2.29, -0.245), (2.248, -0.27), (2.229, -0.3), (2.19, -0.325), (2.12, -0.343), (2.02, -0.346),
           (1.92, -0.34)),
    0.545: ((2.295, TOP), (2.294, -0.245), (2.27, -0.27), (2.245, -0.3), (2.19, -0.325), (2.12, -0.343),
            (2.02, -0.346), (1.92, -0.34)),
    0.66: ((2.295, TOP), (2.31, -0.243), (2.265, -0.268), (2.21, -0.29), (2.16, -0.307), (2.12, -0.315),
           (2.02, -0.32), (1.92, -0.316)),
    0.72: ((2.3, TOP), (2.2, -0.225), (2.12, -0.235), (2.08, -0.242), (2.05, -0.248), (2.02, -0.255), (2.0, -0.261),
           (1.92, -0.276)),
}
bm = bmesh.new()
bm.from_mesh(body.data)
patch = bm.faces.layers.int['patch']
# Its two ends and its front are turned up into the car.
sections = [(x, [*rows, (1.9, -0.24)]) for x, rows in BOX.items()]
sections = ([(sections[0][0] - 0.02, [(z, TOP) for z, _ in sections[0][1]])] + sections
            + [(sections[-1][0] + 0.015, [(z, TOP) for z, _ in sections[-1][1]])])
grid = [[bm.verts.new((x, z, y)) for z, y in rows] for x, rows in sections]
faces = []
for a, b_ in zip(grid, grid[1:]):
    for i in range(len(a) - 1):
        corners = []
        for v in (a[i], b_[i], b_[i + 1], a[i + 1]):
            if all((v.co - u.co).length > 1e-4 for u in corners):
                corners.append(v)
        if len(corners) > 2:
            faces.append(bm.faces.new(corners))
for f in faces:
    f.normal_update()
    # Out of the box: its inside lies above and ahead of every face (Blender's +Y is rearwards, +Z up).
    c = f.calc_center_median()
    if f.normal.dot(c - Vector((0.5, 1.95, -0.2))) < 0:
        f.normal_flip()
    f.material_index, f.smooth, f[patch] = slots_body.index('black'), True, 1
bmesh.ops.triangulate(bm, faces=faces)
bm.to_mesh(body.data)
bm.free()
print(f'under the exhaust: a rounded box of {len(faces)} quads')

pipe = bpy.data.objects['exhaust']
assert pipe.matrix_world.to_3x3().is_identity, 'the loose part keeps the car axes'
x, y, radius, bore, z0, z1, deep = PIPE
middle = Vector((x, (z0 + z1) / 2, y))  # the part's origin, which it turns about when it falls off
slots = [m.name for m in pipe.data.materials]
bm = bmesh.new()
patch = bm.faces.layers.int.new('patch')
tube(bm, [(ring(x, y, radius, z0), 'chrome'), (ring(x, y, radius, z1), 'chrome'), (ring(x, y, bore, z1), 'chrome'),
          (ring(x, y, bore, z1 - deep), 'black'), ([Vector((x, z1 - deep, y))], 'black')], slots, patch, middle)
bm.to_mesh(pipe.data)
bm.free()
pipe.location = middle
pipe.data.set_sharp_from_angle(angle=0.6)
print(f'exhaust: a silencer in the shell and a tail pipe of {len(pipe.data.polygons)} faces out of it')

# Behind the front bumper's end the paint is the front wing's: its lower corner, from under wings.py's patch down
# between that line and the wheel arch (wings.py's circle round the axle, LIP).
LIP = 0.375
arc = [(1.0725 + LIP * np.cos(a), ARCH[0] + LIP * np.sin(a)) for a in np.radians(np.linspace(-6.5, 34, 5))]
line = [(z, y) for y, z in BUMPERS['body_bumper_front']['ends'] if y > -0.296]
corner = [[arc[-1], (line[0][0], -0.046)], [(line[0][0], -0.046), *line[1:]], [line[-1], arc[0]], arc]
for side, tag in ((1, 'L'), (-1, 'R')):
    fit((co, tris), f'front wing corner {tag}', 'body', 'paint', 'side', corner, side=side, detail=0.015, limit=150)

if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
