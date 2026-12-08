"""
Replaces the rim of a car's 'wheel' (its faces in the rim's colour) with a clean one measured on the car's
high-resolution source. Used by the cars' wheel scripts, after blender/tyre.py has made the tyre.

The wheel's local axes: X across (the axle, outside towards +x), Y and Z round it, origin on the axle.

A source's rim has every spoke of its own lumpy shape and torn pieces behind them. It is measured from outside
along the axle, on circles round it: how far out the rim's face is at each radius, how much of each circle is
spoke, and how deep the windows between the spokes are. From that one spoke is built and repeated, with the hub,
the lip out over the tyre's bead, the barrel behind the lip and a plate that closes the wheel's back. Behind the
spokes is the brake: a steel disc as large as the windows show it, which leaves a gap to the barrel, and a caliper
over its edge where the source has a lump in a window.

The game turns the whole wheel, so a caliper goes round with it.
"""

import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

SEGS = 20
STATIONS = 7  # along a spoke
FLANGE = 0.006  # the lip reaches this far out over the tyre's bead, so its corners leave no gap to the tyre
CALIPER = (0.06, 0.015, 22, 0.035)  # how far it reaches in and out from the disc's edge, half its angle, its height


def within(outline, p):
    """Whether the 2D point lies inside the closed outline."""
    a, b = outline, np.roll(outline, -1, axis=0)
    at = a[:, 0] + (p[1] - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1] + 1e-30)  # where each edge is at p's height
    return bool((((a[:, 1] > p[1]) != (b[:, 1] > p[1])) & (p[0] < at)).sum() % 2)


def cut(seen, level, hub, lip, repeats, phase):
    """The windows of a rim whose pattern repeats `repeats` times round the axle, each as 2D points (local y, z)
    round it. `seen(r, angles)` is how far out the source is there and `level(r)` how far out counts as spoke.
    The pattern is the mean of all its repeats and of the two halves either side of a spoke's middle (`phase`),
    which evens out a source whose spokes are each of their own lumpy shape. A window lies about the spoke's
    middle (between a forked spoke's two arms), about the line half way to the next spoke, or beside it, and is
    then built on both sides."""
    from cast import thinned
    half, fine = math.pi / repeats, np.radians(np.arange(0, 360, 0.5))
    rows = np.arange(hub + 0.005, lip - 0.006, 0.0025)
    cols = round(half / math.radians(1))
    wide = half / cols
    rel = (fine - phase) % (2 * half)
    col = np.minimum((np.where(rel > half, 2 * half - rel, rel) / wide).astype(int), cols - 1)
    gap = np.empty((len(rows), cols), bool)
    for i, r in enumerate(rows):
        low = seen(r, fine) < level(r)
        gap[i] = [low[col == c].mean() > 0.5 for c in range(cols)]
    label, found = np.zeros(gap.shape, int), 0
    for i, c in zip(*np.nonzero(gap)):  # the windows: what is open and hangs together
        if label[i, c]:
            continue
        found += 1
        label[i, c], todo = found, [(i, c)]
        while todo:
            a, b = todo.pop()
            for x, y in ((a + 1, b), (a - 1, b), (a, b + 1), (a, b - 1)):
                if 0 <= x < len(rows) and 0 <= y < cols and gap[x, y] and not label[x, y]:
                    label[x, y] = found
                    todo.append((x, y))
    even = np.array([0.25, 0.5, 0.25])
    outlines = []
    for k in range(1, found + 1):
        own = np.nonzero((label == k).any(axis=1))[0]
        if len(own) < 4:
            continue  # a speck
        low = np.array([np.nonzero(label[i] == k)[0].min() for i in own]) * wide
        high = np.array([np.nonzero(label[i] == k)[0].max() + 1 for i in own]) * wide
        middle, edge = (low == 0).mean() > 0.5, (high > half - 1e-9).mean() > 0.5
        low, high = (np.convolve(np.pad(v, 1, mode='edge'), even, mode='valid') for v in (low, high))
        r = rows[own]
        if middle:
            sides = [(-high, high)]
        elif edge:
            sides = [(low, 2 * half - low)]
        else:
            sides = [(low, high), (-high, -low)]
        for first, second in sides:
            ra = np.vstack([np.column_stack([r, first]), np.column_stack([r, second])[::-1]])
            for turn in range(repeats):
                a = phase + turn * 2 * half + ra[:, 1]
                loop = np.column_stack([ra[:, 0] * np.cos(a), ra[:, 0] * np.sin(a)])
                outlines.append(thinned(np.vstack([loop, loop[:1]]), 0.0015)[:-1])
    return outlines


def replace(source, spokes, colour, bead, back, thick=0.03, deep=None, ring=None, dish=None, windows=False,
            flange=FLANGE, name='wheel', brake='chrome'):
    """A rim of `spokes` spokes in `colour`, out to the tyre's bead at r = bead, closed at x = back behind.
    `source` is the source's points and triangles (patch.load); thick is a spoke's depth. `deep` is the brake
    disc's face (x), for a source whose windows are open right through the wheel and show no disc: otherwise it
    is as deep as the windows are, and a caliper is built where the source has a lump in a window. `ring` is the
    inner and outer radius of a ring that joins the spokes part of the way out (a lattice wheel): it is built
    between them, and the spokes keep the width they have on either side of it. `dish` is the radii inside the
    hub where its face turns (a hub sunk as a dish: the foot and the brink of its wall); without it the hub is
    one cone down to a ring at 0.55 of its radius.
    windows=True is for a rim whose spokes fork or cross, which one straight spoke repeated does not show:
    `spokes` is then how many times its pattern repeats round the wheel, and the rim's face is built whole,
    from the hub to the lip, with the source's windows cut in it (cut()). `flange` is how far the lip reaches
    out over the tyre's bead: a real rim's flange is 17 mm high, and with less of it a wheel looks smaller in
    its tyre than the same size does on a car. `name` is the wheel's object, for a car with more wheels than one.
    `brake` is the brake disc's colour: 'dark' behind a white rim, where bare steel hardly shows between the spokes."""
    wheel = bpy.data.objects[name]
    co, tris = source
    tree = BVHTree.FromPolygons(co.tolist(), tris.tolist())

    # The source's wheel seen along the axle: how far out (local x) it is at each radius and angle.
    radii = np.arange(0.01, bead + 0.001, 0.005)
    angles = np.radians(np.arange(0, 360, 2))
    out = np.full((len(radii), len(angles)), np.nan)
    for i, r in enumerate(radii):
        for j, a in enumerate(angles):
            hit = tree.ray_cast(wheel.location + Vector((0.5, r * math.cos(a), r * math.sin(a))), Vector((-1, 0, 0)))[0]
            if hit:
                out[i, j] = hit.x - wheel.location.x
    face = np.nanpercentile(out, 90, axis=1)  # the rim's face at each radius
    solid = np.nan_to_num(out, nan=-1) > face[:, None] - thick
    share = solid.mean(axis=1)
    hub = radii[np.nonzero(share < 0.9)[0][0]] - 0.005  # the windows begin here
    lip = radii[np.nonzero(share < 0.6)[0][-1]] + 0.005  # the lip's ring begins where the windows start to close
    between = (radii > hub) & (radii < lip)
    phase = np.angle((solid[between] * np.exp(1j * spokes * angles)).sum()) / spokes  # a spoke's middle
    seen = deep is None  # whether the source shows a brake behind its windows
    if seen:
        deep = float(np.nanmedian(out[between][~solid[between]]))  # the windows' depth: the brake disc's face
    window = ~solid & ~np.isnan(out) & between[:, None]
    # The disc reaches as far out as the windows show it, going outwards; beyond that one sees through the wheel.
    gone = [i for i in np.nonzero(between & (radii > hub + 0.02))[0]
            if window[i].any() and np.median(out[i][window[i]]) < deep - 0.01]
    disc = radii[gone[0]] - 0.0025 if gone else lip - 0.02
    # The caliper: where something stands 2 cm or more out of the disc in a window.
    lump = window & (out > deep + 0.02) & (radii[:, None] < disc + 0.02)
    caliper = np.angle((lump * np.exp(1j * angles)).sum()) if seen and lump.sum() > 10 else None
    print(f'rim: hub to {hub * 1000:.0f} mm, lip from {lip * 1000:.0f} mm, face {face[between].min() * 1000:.0f} to '
          f'{face[between].max() * 1000:.0f} mm out, spokes from {share[between].max() * 100:.0f} to '
          f'{share[between].min() * 100:.0f} % of the circle; disc to {disc * 1000:.0f} mm at {deep * 1000:.0f} mm '
          f'out, caliper {"at %.0f degrees" % math.degrees(caliper) if caliper is not None else "not found"}')

    def at(r, field):
        return float(np.interp(r, radii, field))

    bm = bmesh.new()
    bm.from_mesh(wheel.data)
    slots = [m.name for m in wheel.data.materials]
    for name in ('dark', 'black', 'chrome'):
        if name not in slots:
            if name not in bpy.data.materials:
                bpy.data.materials.new(name).diffuse_color = (0.04, 0.04, 0.04, 1)  # as the game has 'dark'
            wheel.data.materials.append(bpy.data.materials[name])
            slots.append(name)
    paint, dark, black, steel = (slots.index(name) for name in (colour, 'dark', 'black', brake))
    old = [f for f in bm.faces if f.material_index == paint]
    bmesh.ops.delete(bm, geom=old, context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    kept = set(bm.faces)

    def point(x, r, a):
        return bm.verts.new((x, r * math.cos(a), r * math.sin(a)))

    def quad(corners, away_from, material):
        """A face with its normal away from a point."""
        f = bm.faces.new(corners)
        f.normal_update()
        if f.normal.dot(f.calc_center_median() - Vector(away_from)) < 0:
            f.normal_flip()
        f.material_index = material

    turn = [2 * math.pi * k / SEGS for k in range(SEGS)]
    inside = (deep if seen else back, 0, 0)  # a point in the wheel, behind the rim's face

    def circle(x, r):
        return [point(x, r, a) for a in turn]

    def band(first, second, away_from, material):
        for k in range(SEGS):
            quad([first[k], first[(k + 1) % SEGS], second[(k + 1) % SEGS], second[k]], away_from, material)

    # The hub, with the nut in its middle as the source has it.
    rings = [circle(at(r, face), r) for r in (hub, *(dish or (hub * 0.55,)), 0.012)]
    # A dish's wall faces the axle more than it faces out: seen from a point in the wheel it came out turned, so
    # a dish is turned away from a point far behind the wheel instead.
    behind = (-10, 0, 0) if dish else inside
    for first, second in zip(rings, rings[1:]):
        band(first, second, behind, paint)
    quad(rings[-1], behind, paint)
    if windows:
        # The face whole, with the windows cut in it and a wall round each down to `thick` behind it.
        def seen(r, turns):
            hits = [tree.ray_cast(wheel.location + Vector((0.5, r * math.cos(a), r * math.sin(a))), Vector((-1, 0, 0)))[0]
                    for a in turns]
            return np.array([h.x - wheel.location.x if h else -1 for h in hits])

        edge = circle(at(lip, face), lip)
        loops = [np.array([v.co.yz for v in loop]) for loop in (edge, rings[0])]
        loops += cut(seen, lambda r: at(r, face) - thick / 2, hub, lip, spokes, phase)
        points = np.vstack(loops)
        starts = np.cumsum([0] + [len(loop) for loop in loops])
        edges = [(a + i, a + (i + 1) % (b - a)) for a, b in zip(starts, starts[1:]) for i in range(b - a)]
        mesh = delaunay_2d_cdt([Vector(q) for q in points], edges, [list(range(starts[1]))], 1, 1e-7)
        assert len(mesh[0]) == len(points) and all(len(x) == 1 for x in mesh[3]), \
            'rim: two windows cross, or one crosses the hub or the lip'
        own = [x[0] for x in mesh[3]]  # each point of the mesh as one of those given
        verts = edge + rings[0] + [point(at(float(np.hypot(*q)), face), float(np.hypot(*q)), math.atan2(q[1], q[0]))
                                   for q in points[starts[2]:]]
        for tri in ([own[i] for i in t] for t in mesh[2]):
            if not any(within(loop, points[tri].mean(axis=0)) for loop in loops[1:]):
                quad([verts[i] for i in tri], inside, paint)
        for a, b in zip(starts[2:], starts[3:]):
            front = verts[a:b]
            behind = [bm.verts.new(v.co - Vector((thick, 0, 0))) for v in front]
            core = sum((v.co for v in front), Vector()) / len(front)
            for i in range(len(front)):
                j = (i + 1) % len(front)
                quad([front[i], front[j], behind[j], behind[i]], (front[i].co + front[j].co) - core, paint)
        print(f'rim: {len(loops) - 2} windows cut in its face')
        spokes = 0
    # The spokes: the face, and a wall either side down to `thick` behind it.
    stations = np.linspace(hub, lip, STATIONS)
    spoke = np.ones(len(radii), bool)  # the circles that show the spokes' own width
    if ring:
        # The spokes have a station on either edge of the ring and none inside it, and outside it they are stays
        # that keep their width out to the lip: read at the lip itself, they flared into it.
        stations = np.sort(np.concatenate([stations[(stations < ring[0] - 0.008) | (stations > ring[1] + 0.008)], ring]))
        spoke = ((radii < ring[0] - 0.006) | (radii > ring[1] + 0.006)) & (radii < lip - 0.008)

    def breadth(r):  # half the angle a spoke takes up at a radius
        return max(float(np.interp(r, radii[spoke], share[spoke])), 0.12) * math.pi / max(spokes, 1)

    halves = [breadth(r) for r in stations]
    # A broad spoke is bent round the axle in steps no longer than the rings': a straight end across it would
    # leave a crescent open under the lip, or stand out over the tyre with its corners.
    across = max(1, math.ceil(2 * max(halves) * SEGS / (2 * math.pi)))
    for s in range(spokes):
        middle = phase + 2 * math.pi * s / spokes
        rows = []
        for k, (r, wide) in enumerate(zip(stations, halves)):
            if k == len(stations) - 1:
                r /= math.cos(wide / across)  # each step of the spoke's end reaches the lip's ring at its middle
            x = at(r, face)
            spread = [middle + wide * (2 * i / across - 1) for i in range(across + 1)]
            rows.append(([point(x, r, a) for a in spread], [point(x - thick, r, a) for a in (spread[0], spread[-1])]))
        for (a, a_back), (b, b_back) in zip(rows, rows[1:]):
            core = (a[0].co + a[-1].co + b[0].co + b[-1].co) / 4 - Vector((thick, 0, 0))
            for i in range(across):
                quad([a[i], a[i + 1], b[i + 1], b[i]], core, paint)
            # A wall faces away from the face beside it. Its place against the spoke's middle says little where a
            # broad spoke flares along the lip: there the wall runs round the axle, and came out turned.
            quad([a[0], b[0], b_back[0], a_back[0]], (a[0].co + a[1].co + b[1].co + b[0].co) / 4, paint)
            quad([a[-1], b[-1], b_back[1], a_back[1]], (a[-2].co + a[-1].co + b[-1].co + b[-2].co) / 4, paint)
    # The ring: a piece from each spoke's side to the next one's, with a wall towards the axle and one away from it.
    for s in range(spokes if ring else 0):
        start = phase + 2 * math.pi * s / spokes
        rows = []
        for r in ring:
            x, ends = at(r, face), (start + breadth(r), start + 2 * math.pi / spokes - breadth(r))
            rows.append(([point(x, r, a) for a in ends], [point(x - thick, r, a) for a in ends]))
        (a, a_back), (b, b_back) = rows
        core = (a[0].co + a[1].co + b[0].co + b[1].co) / 4 - Vector((thick / 2, 0, 0))
        for corners in ([a[0], a[1], b[1], b[0]], [a[0], a[1], a_back[1], a_back[0]], [b[0], b[1], b_back[1], b_back[0]]):
            quad(corners, core, paint)
    # The lip out to the bead, the barrel behind it, the brake disc and the wheel's back.
    outer = [circle(at(lip, face), lip), circle(at(bead - 0.005, face), bead + flange), circle(deep - 0.02, lip)]
    band(outer[0], outer[1], inside, paint)
    for k in range(SEGS):  # the barrel faces the axle
        quad([outer[0][k], outer[0][(k + 1) % SEGS], outer[2][(k + 1) % SEGS], outer[2][k]],
             (0, 2 * outer[0][k].co.y, 2 * outer[0][k].co.z), paint)
    band(circle(deep, disc), circle(deep, 0.03), (deep - 1, 0, 0), steel)
    if caliper is not None:
        reach_in, reach_out, half, height = CALIPER
        core = (deep, (disc - reach_in / 2) * math.cos(caliper), (disc - reach_in / 2) * math.sin(caliper))
        steps = [caliper + math.radians(half) * k / 2 for k in (-2, -1, 0, 1, 2)]
        low, high, far = disc - reach_in, disc + reach_out, deep + height
        corner = {(r, x): [point(x, r, a) for a in steps] for r in (low, high) for x in (deep, far)}
        for k in range(len(steps) - 1):
            for a, b in (((low, far), (high, far)), ((low, deep), (low, far)), ((high, deep), (high, far))):
                quad([corner[a][k], corner[a][k + 1], corner[b][k + 1], corner[b][k]], core, dark)
        for k in (0, -1):
            quad([corner[(low, deep)][k], corner[(low, far)][k], corner[(high, far)][k], corner[(high, deep)][k]],
                 core, dark)
    quad(circle(back, bead), (1, 0, 0), black)
    new = [f for f in bm.faces if f not in kept]
    bmesh.ops.triangulate(bm, faces=[f for f in new if len(f.verts) > 3])
    print(f'rim: {len(old)} triangles replaced by {len(bm.faces) - len(kept)}')
    bm.to_mesh(wheel.data)
    bm.free()
