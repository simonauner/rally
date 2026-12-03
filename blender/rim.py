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

SEGS = 20
STATIONS = 7  # along a spoke
FLANGE = 0.006  # the lip reaches this far out over the tyre's bead, so its corners leave no gap to the tyre
CALIPER = (0.06, 0.015, 22, 0.035)  # how far it reaches in and out from the disc's edge, half its angle, its height


def replace(source, spokes, colour, bead, back, thick=0.03, deep=None):
    """A rim of `spokes` spokes in `colour`, out to the tyre's bead at r = bead, closed at x = back behind.
    `source` is the source's points and triangles (patch.load); thick is a spoke's depth. `deep` is the brake
    disc's face (x), for a source whose windows are open right through the wheel and show no disc: otherwise it
    is as deep as the windows are, and a caliper is built where the source has a lump in a window."""
    wheel = bpy.data.objects['wheel']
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
    paint, dark, black, steel = (slots.index(name) for name in (colour, 'dark', 'black', 'chrome'))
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

    def ring(x, r):
        return [point(x, r, a) for a in turn]

    def band(first, second, away_from, material):
        for k in range(SEGS):
            quad([first[k], first[(k + 1) % SEGS], second[(k + 1) % SEGS], second[k]], away_from, material)

    # The hub, with the nut in its middle as the source has it.
    rings = [ring(at(r, face), r) for r in (hub, hub * 0.55, 0.012)]
    band(rings[0], rings[1], inside, paint)
    band(rings[1], rings[2], inside, paint)
    quad(rings[2], inside, paint)
    # The spokes: the face, and a wall either side down to `thick` behind it.
    stations = np.linspace(hub, lip, STATIONS)
    halves = [max(at(r, share), 0.12) * math.pi / spokes for r in stations]
    # A broad spoke is bent round the axle in steps no longer than the rings': a straight end across it would
    # leave a crescent open under the lip, or stand out over the tyre with its corners.
    across = max(1, math.ceil(2 * max(halves) * SEGS / (2 * math.pi)))
    for s in range(spokes):
        middle = phase + 2 * math.pi * s / spokes
        rows = []
        for k, (r, half) in enumerate(zip(stations, halves)):
            if k == STATIONS - 1:
                r /= math.cos(half / across)  # each step of the spoke's end reaches the lip's ring at its middle
            x = at(r, face)
            spread = [middle + half * (2 * i / across - 1) for i in range(across + 1)]
            rows.append(([point(x, r, a) for a in spread], [point(x - thick, r, a) for a in (spread[0], spread[-1])]))
        for (a, a_back), (b, b_back) in zip(rows, rows[1:]):
            core = (a[0].co + a[-1].co + b[0].co + b[-1].co) / 4 - Vector((thick, 0, 0))
            for i in range(across):
                quad([a[i], a[i + 1], b[i + 1], b[i]], core, paint)
            # A wall faces away from the face beside it. Its place against the spoke's middle says little where a
            # broad spoke flares along the lip: there the wall runs round the axle, and came out turned.
            quad([a[0], b[0], b_back[0], a_back[0]], (a[0].co + a[1].co + b[1].co + b[0].co) / 4, paint)
            quad([a[-1], b[-1], b_back[1], a_back[1]], (a[-2].co + a[-1].co + b[-1].co + b[-2].co) / 4, paint)
    # The lip out to the bead, the barrel behind it, the brake disc and the wheel's back.
    outer = [ring(at(lip, face), lip), ring(at(bead - 0.005, face), bead + FLANGE), ring(deep - 0.02, lip)]
    band(outer[0], outer[1], inside, paint)
    for k in range(SEGS):  # the barrel faces the axle
        quad([outer[0][k], outer[0][(k + 1) % SEGS], outer[2][(k + 1) % SEGS], outer[2][k]],
             (0, 2 * outer[0][k].co.y, 2 * outer[0][k].co.z), paint)
    band(ring(deep, disc), ring(deep, 0.03), (deep - 1, 0, 0), steel)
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
    quad(ring(back, bead), (1, 0, 0), black)
    new = [f for f in bm.faces if f not in kept]
    bmesh.ops.triangulate(bm, faces=[f for f in new if len(f.verts) > 3])
    print(f'rim: {len(old)} triangles replaced by {len(bm.faces) - len(kept)}')
    bm.to_mesh(wheel.data)
    bm.free()
