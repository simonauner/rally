"""
Rebuilds the Kvarn 240's greenhouse round its glass: the roof, the A- and C-pillars, the roof's edges over the side
windows, the B-posts and the dividers ahead of the quarter windows, and saves the file. Run once, after arches.py; the
.blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/greenhouse.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead.

The glass is already patches (glass.py), so their own edges are the outlines: each piece is a strip between two of
them, or between one and the roof's side line, and shares the glass's points, which leaves no slit. Between its edges
a strip has a few rows of points laid onto the source, outwards. A row 14 mm in from a glass edge parts the black seal
from the paint; the posts between the side windows are black all over. The roof is a grid between the screens' top
edges and the side lines. The old mesh above the belt, between the cowl and the rear deck, is taken out. The faces on
a side go to the door whose window they frame (doors.py's outlines), the rest to the shell, and all are marked as
patches, which blender/reduce.py leaves alone.
"""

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

args = sys.argv[sys.argv.index('--') + 1:]
SEAL = 0.014
EVEN = 4  # passes of evening out along a strip's rows

# The glass's corners, as glass.py draws them: the screens' left halves seen from above, car (x, z), and the side
# windows from the side, car (z, y).
SCREENS = {'windscreen': {'base': (0.69, 0.499), 'top': (0.603, 0.175)},
           'rear': {'top': (0.575, -1.377), 'base': (0.644, -1.67)}}
SIDES = {'front': {'low_rear': (-0.343, 0.377), 'low_front': (0.379, 0.377), 'top_front': (0.095, 0.672),
                   'top_rear': (-0.367, 0.727)},
         'door': {'low_rear': (-1.126, 0.384), 'low_front': (-0.463, 0.38), 'top_front': (-0.457, 0.729),
                  'top_rear': (-1.033, 0.705)},
         'quarter': {'low_rear': (-1.462, 0.402), 'low_front': (-1.193, 0.386), 'top_front': (-1.105, 0.697),
                     'top_rear': (-1.3, 0.6)}}
# The roof's side line, between the roof panel and its edge over the side windows, seen from above, (|x|, z), between
# the screens' top corners.
ROOF_SIDE = [(0.607, 0.14), (0.61, 0.11), (0.612, 0.08), (0.622, -0.02), (0.626, -0.2), (0.626, -0.62), (0.626, -1.0), (0.617, -1.18),
             (0.6, -1.28)]
# The old mesh goes from above the belt, seen from the side, (z, y), between the A-pillar's foot and the C's, whose
# places are the screens' lower corners.
BELT = [(0.379, 0.377), (-0.4, 0.379), (-1.193, 0.385), (-1.462, 0.402)]
# The doors' outlines (doors.py), seen from the side.
DOORS = {'front': [(0.47, -0.29), (0.47, 0.37), (0.085, 0.745), (-0.405, 0.745), (-0.405, -0.29)],
         'rear': [(-0.405, -0.29), (-0.405, 0.745), (-1.089, 0.745), (-1.185, 0.40), (-1.2, 0.2), (-1.2, -0.29)]}

co, tris = load(args[0])
source = BVHTree.FromPolygons(co.tolist(), tris.tolist())
shell = [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]


def v3(c):
    """A car point as Blender's."""
    return Vector((c[0], -c[2], c[1]))


def glass_loops():
    """The outline of every glass patch: lists of Blender points in order round it."""
    loops = []
    for obj in shell:
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        mark = bm.faces.layers.int.get('patch')
        slot = [m.name for m in obj.data.materials].index('glass')
        faces = {f for f in bm.faces if mark and f[mark] and f.material_index == slot}
        edges = {e for f in faces for e in f.edges if sum(g in faces for g in e.link_faces) == 1}
        while edges:
            e = edges.pop()
            ring = [e.verts[0], e.verts[1]]
            while ring[-1] != ring[0]:
                e = next(x for x in ring[-1].link_edges if x in edges)
                edges.remove(e)
                ring.append(e.other_vert(ring[-1]))
            loops.append([v.co.copy() for v in ring[:-1]])
        bm.free()
    return loops


LOOPS = glass_loops()


def corner(loop, flat, at):
    return min(range(len(loop)), key=lambda i: (Vector(flat(loop[i])) - Vector(at)).length)


def chain(loop, flat, a, b, avoid=None):
    """The loop's points from the corner a to the corner b, the way that does not pass the corner `avoid`."""
    i, j = corner(loop, flat, a), corner(loop, flat, b)
    ways = []
    for step in (1, -1):
        way = [i]
        while way[-1] != j:
            way.append((way[-1] + step) % len(loop))
        ways.append(way)
    if avoid:
        k = corner(loop, flat, avoid)
        ways = [w for w in ways if k not in w] or ways
    return [loop[k] for k in min(ways, key=lambda w: sum((loop[x] - loop[y]).length for x, y in zip(w, w[1:])))]


def above(p):
    c = to_car(p)
    return c.x, c.z


def side_on(p):
    c = to_car(p)
    return c.z, c.y


def screen_loop(name, side):
    """The screen's loop, and its corners on one side."""
    want = SCREENS[name]
    mid = (want['base'][1] + want['top'][1]) / 2
    loop = min((l for l in LOOPS if abs(sum(to_car(p).x for p in l) / len(l)) < 0.2),
               key=lambda l: abs(sum(to_car(p).z for p in l) / len(l) - mid))
    return loop, {k: (side * x, z) for k, (x, z) in want.items()}


def side_loop(name, side):
    want = SIDES[name]
    zm = sum(z for z, _ in want.values()) / 4
    return min((l for l in LOOPS if sum(to_car(p).x for p in l) / len(l) * side > 0.5),
               key=lambda l: abs(sum(to_car(p).z for p in l) / len(l) - zm))


def lengths(line):
    d = [0.0]
    for a, b in zip(line, line[1:]):
        d.append(d[-1] + (b - a).length)
    return d


def at(line, t):
    d = lengths(line)
    s = t * d[-1]
    for k in range(len(line) - 1):
        if s <= d[k + 1] or k == len(line) - 2:
            return line[k].lerp(line[k + 1], (s - d[k]) / max(d[k + 1] - d[k], 1e-9))


def on_source(p, way, reach=0.05):
    """The source's surface at p, seen from outside along `way`; p itself where the source is not within reach."""
    hit = source.ray_cast(p + way * 0.12, -way, 0.2)[0]
    return hit if hit and (hit - p).length < reach else p


faces = []  # (three Blender points, colour)
FEET = []  # the pillars' lower ends: their points from one edge to the other, the bands' colours and the way out


def zipper(first, second, colour, way):
    """Triangles between two lines of points that run the same way, facing `way`."""
    i = j = 0
    ta, tb = [d / lengths(first)[-1] for d in lengths(first)], [d / lengths(second)[-1] for d in lengths(second)]
    while i < len(first) - 1 or j < len(second) - 1:
        if j == len(second) - 1 or (i < len(first) - 1 and ta[i + 1] <= tb[j + 1]):
            tri = [first[i], first[i + 1], second[j]]
            i += 1
        else:
            tri = [first[i], second[j + 1], second[j]]
            j += 1
        if min((tri[0] - tri[1]).length, (tri[1] - tri[2]).length, (tri[2] - tri[0]).length) < 1e-5:
            continue
        if (tri[1] - tri[0]).cross(tri[2] - tri[0]).dot(way) < 0:
            tri[1], tri[2] = tri[2], tri[1]
        faces.append((tri, colour))


def strip(p, q, way, stations, middle=(), seal=(True, True), colour='paint', feet=(), round_edge=False):
    """A strip between the lines p and q: a row SEAL in from a sealed edge, rows at the shares `middle` between them,
    all with `stations` points, laid onto the source along `way`. With `round_edge` the middle rows are not laid onto the
    source but rounded off between the lines p and q, whose corner is the outer one: the source's ridge there would
    else catch a row and leave a fold along the edge."""
    way = way.normalized()
    ts = np.linspace(0, 1, stations)

    def row(share_of):
        flat = []
        for t in ts:
            a, b = at(p, t), at(q, t)
            flat.append(a.lerp(b, share_of((a - b).length)))
        # How far each point moves onto the source, evened out along the row: the source's ridges would else catch
        # one point and miss the next, and the strip would fold.
        off = [Vector()] + [on_source(x, way) - x for x in flat[1:-1]] + [Vector()]
        for _ in range(EVEN):
            off = [off[0]] + [(off[i - 1] + off[i] * 2 + off[i + 1]) / 4 for i in range(1, len(off) - 1)] + [off[-1]]
        return [x + d for x, d in zip(flat, off)]

    rows, bands = [list(p)], []
    if seal[0]:
        rows.append(row(lambda w: min(SEAL / max(w, 1e-6), 0.4)))
        bands.append('black')
    for s in middle:
        if round_edge:
            # The rounding fades out over the strip's first and last stretches, where the pillars' corners pull a and b
            # apart and it would stick out as teeth.
            def fade(t):
                k = min(max((min(t, 1 - t) - 0.17) / 0.25, 0), 1)
                return k * k * (3 - 2 * k)

            rows.append([a.lerp(b, s) + (Vector((b.x, a.y, a.z)) - a.lerp(b, 0.5)) * (2 * s * (1 - s)) * fade(t)
                         for t, a, b in ((t, at(p, t), at(q, t)) for t in ts)])
        else:
            rows.append(row(lambda w, s=s: s))
        bands.append(colour)
    if seal[1]:
        rows.append(row(lambda w: max(1 - SEAL / max(w, 1e-6), 0.6)))
        bands.append(colour)
        bands.append('black')
    else:
        bands.append(colour)
    rows.append(list(q))
    for (a, b), shade in zip(zip(rows, rows[1:]), bands):
        zipper(a, b, shade, way)
    for end in feet:
        FEET.append(([r[end] for r in rows], list(bands), way))


top_edges = {}
roof_lines = {}
for side in (1, -1):
    out = Vector((side, 0, 0))
    ws, wc = screen_loop('windscreen', side)
    rs, rc = screen_loop('rear', side)
    glass = {n: side_loop(n, side) for n in SIDES}
    g = SIDES

    # The screens' side edges, from the base up and from the top down.
    a_screen = chain(ws, above, wc['base'], wc['top'], (-wc['top'][0], wc['top'][1]))
    c_screen = chain(rs, above, rc['top'], rc['base'], (-rc['base'][0], rc['base'][1]))
    # The side line along the roof, from the windscreen's top corner to the rear screen's, laid on from above.
    line = [a_screen[-1]]
    for x, z in ROOF_SIDE:
        hit = source.ray_cast(v3((side * x, 2, z)), Vector((0, 0, -1)))[0]
        line.append(hit)
    line.append(c_screen[0])
    roof_lines[side] = line

    front_a = chain(glass['front'], side_on, g['front']['low_front'], g['front']['top_front'], g['front']['low_rear'])
    front_top = chain(glass['front'], side_on, g['front']['top_front'], g['front']['top_rear'], g['front']['low_front'])
    front_back = chain(glass['front'], side_on, g['front']['low_rear'], g['front']['top_rear'], g['front']['low_front'])
    door_front = chain(glass['door'], side_on, g['door']['low_front'], g['door']['top_front'], g['door']['low_rear'])
    door_top = chain(glass['door'], side_on, g['door']['top_front'], g['door']['top_rear'], g['door']['low_front'])
    door_back = chain(glass['door'], side_on, g['door']['low_rear'], g['door']['top_rear'], g['door']['low_front'])
    quarter_front = chain(glass['quarter'], side_on, g['quarter']['low_front'], g['quarter']['top_front'],
                          g['quarter']['low_rear'])
    quarter_back = chain(glass['quarter'], side_on, g['quarter']['top_front'], g['quarter']['low_rear'],
                         g['quarter']['low_front'])

    # The A-pillar: between the windscreen and the front door's window, the foot at the cowl.
    strip(a_screen, front_a, Vector((side * 0.75, -0.45, 0.45)), 6, middle=(0.5,), feet=(0,))
    # The roof's edge: between the side line and the side windows' tops, over the posts between them.
    low = front_top + door_top + [quarter_front[-1]]
    strip(line, low, Vector((side * 0.7, 0, 0.7)), 25, middle=(0.5,), seal=(False, True), round_edge=True)
    # The posts.
    strip(front_back, door_front, out, 4, middle=(0.5,), seal=(False, False), colour='black')
    strip(door_back, quarter_front, out, 4, seal=(False, False), colour='black')
    # The C-pillar: between the rear screen and the quarter window.
    strip(c_screen, quarter_back, Vector((side * 0.75, 0.45, 0.45)), 8, middle=(0.35, 0.65), feet=(-1,))

    if side == 1:
        feet_at = (a_screen[0], c_screen[-1])
    top_edges[side] = (chain(ws, above, wc['top'], (0, 0.239), wc['base']),
                       chain(rs, above, rc['top'], (0, -1.395), rc['base']))

# The roof: a grid from the right side line to the left, between the screens' top edges.
front = top_edges[-1][0] + top_edges[1][0][::-1][1:]
rear = top_edges[-1][1] + top_edges[1][1][::-1][1:]
up = Vector((0, 0, 1))
COLS, ROWS = 11, 9
left, right = roof_lines[1], roof_lines[-1]


def roof_point(u, v):
    """The roof at u across (0 right, 1 left) and v along (0 front, 1 rear): a Coons patch laid onto the source."""
    top, bottom, l, r = at(front, u), at(rear, u), at(right, v), at(left, v)
    corners = (at(front, 0) * ((1 - u) * (1 - v)) + at(front, 1) * (u * (1 - v)) + at(rear, 0) * ((1 - u) * v)
               + at(rear, 1) * (u * v))
    p = top * (1 - v) + bottom * v + l * (1 - u) + r * u - corners
    return on_source(p, up)


def inset(edge, v, towards):
    """A roof row SEAL in from a screen's edge."""
    return [at(edge, 0)] + [on_source(at(edge, u) + (at(towards, u) - at(edge, u)).normalized() * SEAL, up)
                            for u in np.linspace(0, 1, COLS)[1:-1]] + [at(edge, 1)]


span = (at(rear, 0.5) - at(front, 0.5)).length
first, last = SEAL / span, 1 - SEAL / span
# The side lines' points are the grid's ends, so the roof meets the edges over the windows point for point.
vs = sorted({round(d / lengths(left)[-1], 4) for d in lengths(left)[1:-1]})
rows = [list(front), inset(front, first, rear)]
for v in vs:
    rows.append([at(right, v)] + [roof_point(u, v) for u in np.linspace(0, 1, COLS)[1:-1]] + [at(left, v)])
rows += [inset(rear, last, front), list(rear)]
for k, (a, b) in enumerate(zip(rows, rows[1:])):
    zipper(a, b, 'black' if k in (0, len(rows) - 2) else 'paint', up)
# The inset rows start and end at the corners; the side lines' first and last stretches close onto them.
print(f'greenhouse: {len(faces)} triangles built, the roof {len(rows)} rows by {COLS}')

# Take out the old mesh above the belt.
front_foot, rear_foot = to_car(feet_at[0]), to_car(feet_at[1])
line_of_belt = [(front_foot.z + 0.004, front_foot.y + 0.01), (front_foot.z, front_foot.y + 0.006), *BELT,
                (rear_foot.z, rear_foot.y + 0.008), (rear_foot.z - 0.004, rear_foot.y + 0.012)]
removed = 0
for obj in shell:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mark = bm.faces.layers.int.get('patch') or bm.faces.layers.int.new('patch')
    poly = line_of_belt + [(rear_foot.z - 0.004, 1.0), (front_foot.z + 0.004, 1.0)]

    def pick(f, c, mark=mark):
        if f[mark] or not (rear_foot.z - 0.004 < c.z < front_foot.z + 0.004 and c.y > 0.37):
            return False
        # In the middle of the car only the roof: the cowl and the rear deck stay.
        return abs(c.x) > 0.5 or (c.y > 0.66 and -1.42 < c.z < 0.24)

    for side in (1, -1):
        cut(bm, poly, 'side', lambda f, c, side=side: c.x * side > 0.5 and pick(f, c), slack=0.001)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    gone = [f for f in bm.faces if pick(f, c := to_car(f.calc_center_median())) and inside(poly, (c.z, c.y))]
    removed += len(gone)
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()

# A pillar's foot is closed to the old mesh's cut edge under it, point for point, or a slit would show there.
rim = []
for obj in shell:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mark = bm.faces.layers.int.get('patch')
    rim += [v.co.copy() for e in bm.edges if e.is_boundary and not e.link_faces[0][mark] for v in e.verts]
    bm.free()
for edge, bands, way in FEET:
    a, b = edge[0], edge[-1]
    along = b - a
    found = {}
    for p in rim:
        t = (p - a).dot(along) / along.length_squared
        if -0.03 < t < 1.03 and (p - (a + along * min(max(t, 0), 1))).length < 0.065 and p.z < max(a.z, b.z) + 0.012:
            found[tuple(round(x, 4) for x in p)] = (t, p)
    below = [p for _, p in sorted(found.values(), key=lambda x: x[0])]
    if len(below) > 1:
        zipper(edge, below, 'paint', way)
    print(f'greenhouse: a foot of {len(edge)} points closed to {len(below)} of the cut edge')

# Lay the new faces into the parts: a side's into the door whose window they frame.
parts = {}
for tri, colour in faces:
    c = to_car((tri[0] + tri[1] + tri[2]) / 3)
    name = 'body'
    if abs(c.x) > 0.55 and c.y < 0.755:
        for door, poly in DOORS.items():
            if inside(poly, (c.z, c.y)):
                name = f'body_door_{door}_{"L" if c.x > 0 else "R"}'
    parts.setdefault(name, []).append((tri, colour))
for name, ours in parts.items():
    obj = bpy.data.objects[name]
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mark = bm.faces.layers.int.get('patch')
    made = {}
    for tri, colour in ours:
        verts = []
        for p in tri:
            key = tuple(round(x, 5) for x in p)
            if key not in made:
                made[key] = bm.verts.new(p)
            verts.append(made[key])
        if len(set(verts)) < 3 or bm.faces.get(verts):
            continue
        f = bm.faces.new(verts)
        f.material_index, f.smooth, f[mark] = slots.index(colour), True, 1
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.set_sharp_from_angle(angle=0.7)
print(f'greenhouse: {removed} old triangles -> {sum(len(o) for o in parts.values())}, '
      + ', '.join(f'{n} {len(o)}' for n, o in sorted(parts.items())))
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
