"""
Replaces the Kvarn 240's rim (the wheel's chrome faces) with a clean one of the same measurements, and saves the
file. Run once, after lamps.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/rim.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. This is blender/soraTurbo/rim.py with this car's measurements and colours. The old rim
had torn windows and a toothed outer edge, and its every spoke a shape of its own. The source's is measured from
outside along the axle, on circles round it: how far out the rim's face is at each radius, how much of each circle is
spoke, and how deep the windows between the spokes are. From that and from the spoke's outline in HUB to NARROW, one spoke is built and repeated five times, with the
hub, the lip out over the tyre's bead, the barrel behind the lip and a plate that closes the wheel's back. Behind the
spokes is the brake: a dark disc as large as the source's, and a black caliper over its edge where the source has a
lump in a window. The faces are marked as patches, which blender/reduce.py leaves alone. The reference wheels, which
only show in renders, get the new wheel too.

The game turns the whole wheel, so the caliper goes round with it.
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
from patch import load  # noqa: E402

SPOKES, SEGS = 5, 20
BEAD, BACK = 0.198, -0.08  # the tyre's bead (the old rim's lip reached 6 mm past it), and where the back is closed
RAISE = 0.0065  # the source's wheel sits this much higher than the game's, from its tread's lower arc
STATIONS = 4  # along a spoke
# The spokes, read off the source seen along the axle: where the hub ends and the windows close, and a spoke's half
# width there; its sides are straight between them.
HUB, LIP, WIDE, NARROW = 0.068, 0.176, 0.033, 0.027
FLANGE = 0.006  # the lip reaches this far out over the tyre's bead, so its corners leave no gap to the tyre
THICK = 0.03  # a spoke's depth
CALIPER = (0.06, 0.015, 22, 0.035)  # how far it reaches in and out from the disc's edge, half its angle, its height

args = sys.argv[sys.argv.index('--') + 1:]
wheel = bpy.data.objects['wheel']
co, tris = load(args[0])
tree = BVHTree.FromPolygons(co.tolist(), tris.tolist())

# The source's wheel seen along the axle: how far out (local x) it is at each radius and angle.
radii = np.arange(0.01, BEAD + 0.001, 0.005)
angles = np.radians(np.arange(0, 360, 2))
out = np.full((len(radii), len(angles)), np.nan)
for i, r in enumerate(radii):
    for j, a in enumerate(angles):
        hit = tree.ray_cast(wheel.location + Vector((0.5, r * math.cos(a), r * math.sin(a) + RAISE)), Vector((-1, 0, 0)))[0]
        if hit:
            out[i, j] = hit.x - wheel.location.x
face = np.nanpercentile(out, 90, axis=1)  # the rim's face at each radius
solid = np.nan_to_num(out, nan=-1) > face[:, None] - THICK
share = solid.mean(axis=1)
open_at = np.nonzero(share < 0.9)[0]  # the circles the windows reach
hub, lip = radii[open_at[0]] - 0.005, radii[open_at[-1]] + 0.005
lip = radii[np.nonzero(share < 0.6)[0][-1]] + 0.005  # the lip's ring begins where the windows start to close
between = (radii > hub) & (radii < lip)
phase = np.angle((solid[between] * np.exp(1j * SPOKES * angles)).sum()) / SPOKES  # a spoke's middle
deep = float(np.nanmedian(out[between][~solid[between]]))  # the windows' depth: the brake disc's face
window = ~solid & ~np.isnan(out) & between[:, None]
# The disc reaches as far out as the windows show it, going outwards; beyond that one sees through the wheel.
gone = [i for i in np.nonzero(between & (radii > hub + 0.02))[0] if window[i].any() and np.median(out[i][window[i]]) < deep - 0.01]
disc = radii[gone[0]] - 0.0025
# The caliper: where something stands 2 cm or more out of the disc in a window.
lump = window & (out > deep + 0.02) & (radii[:, None] < disc + 0.02)
caliper = np.angle((lump * np.exp(1j * angles)).sum()) if lump.sum() > 10 else None
print(f'rim: hub to {hub * 1000:.0f} mm, lip from {lip * 1000:.0f} mm, face {face[between].min() * 1000:.0f} to '
      f'{face[between].max() * 1000:.0f} mm out, spokes from {share[between].max() * 100:.0f} to '
      f'{share[between].min() * 100:.0f} % of the circle; disc to {disc * 1000:.0f} mm at {deep * 1000:.0f} mm out, '
      f'caliper {"at %.0f degrees" % math.degrees(caliper) if caliper is not None else "not found"}')


hub, lip = HUB, LIP


def at(r, field):
    return float(np.interp(r, radii, field))


bm = bmesh.new()
bm.from_mesh(wheel.data)
slots = [m.name for m in wheel.data.materials]
for name in ('dark', 'black', 'chrome'):
    if name not in slots:
        wheel.data.materials.append(bpy.data.materials[name])
        slots.append(name)
metal, dark, black = slots.index('chrome'), slots.index('dark'), slots.index('black')
old = [f for f in bm.faces if f.material_index == metal]
bmesh.ops.delete(bm, geom=old, context='FACES_ONLY')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
done = bm.faces.layers.int.get('patch') or bm.faces.layers.int.new('patch')
before = len(bm.faces)


def point(x, r, a):
    return bm.verts.new((x, r * math.cos(a), r * math.sin(a)))


def quad(corners, away_from, material):
    """A face with its normal away from a point."""
    f = bm.faces.new(corners)
    f.normal_update()
    if f.normal.dot(f.calc_center_median() - Vector(away_from)) < 0:
        f.normal_flip()
    f.material_index = material
    f[done] = 1


turn = [2 * math.pi * k / SEGS for k in range(SEGS)]
inside = (deep, 0, 0)  # a point in the wheel, behind the rim's face


def ring(x, r):
    return [point(x, r, a) for a in turn]


def band(first, second, away_from, material):
    for k in range(SEGS):
        quad([first[k], first[(k + 1) % SEGS], second[(k + 1) % SEGS], second[k]], away_from, material)


# The hub, with the nut in its middle as the source has it.
rings = [ring(at(r, face), r) for r in (hub, hub * 0.55, 0.012)]
band(rings[0], rings[1], inside, metal)
band(rings[1], rings[2], inside, metal)
quad(rings[2], inside, metal)
# The spokes: the face, and a wall either side down to THICK behind it.
stations = np.linspace(hub, lip, STATIONS)
for s in range(SPOKES):
    middle = phase + 2 * math.pi * s / SPOKES
    rows = []
    for k, r in enumerate(stations):
        half = math.asin((WIDE + (NARROW - WIDE) * (r - hub) / (lip - hub)) / r)
        if k == STATIONS - 1:
            r /= math.cos(half)  # the spoke's straight end reaches the lip's ring at its middle, its corners under it
        x = at(r, face)
        rows.append([point(x, r, middle + side * half) for side in (-1, 1)] + [point(x - THICK, r, middle + side * half) for side in (-1, 1)])
    for a, b in zip(rows, rows[1:]):
        core = (a[0].co + a[1].co + b[0].co + b[1].co) / 4 - Vector((THICK, 0, 0))
        quad([a[0], a[1], b[1], b[0]], core, metal)
        quad([a[0], b[0], b[2], a[2]], core, metal)
        quad([a[1], b[1], b[3], a[3]], core, metal)
# The lip out to the bead, the barrel behind it, the brake disc and the wheel's back.
outer = [ring(at(lip, face), lip), ring(at(BEAD - 0.005, face), BEAD + FLANGE), ring(deep - 0.02, lip)]
band(outer[0], outer[1], inside, metal)
for k in range(SEGS):  # the barrel faces the axle
    quad([outer[0][k], outer[0][(k + 1) % SEGS], outer[2][(k + 1) % SEGS], outer[2][k]],
         (0, 2 * outer[0][k].co.y, 2 * outer[0][k].co.z), metal)
band(ring(deep, disc), ring(deep, 0.03), (deep - 1, 0, 0), dark)
if caliper is not None:
    reach_in, reach_out, half, height = CALIPER
    core = (deep, (disc - reach_in / 2) * math.cos(caliper), (disc - reach_in / 2) * math.sin(caliper))
    steps = [caliper + math.radians(half) * k / 2 for k in (-2, -1, 0, 1, 2)]
    corner = {(r, x): [point(x, r, a) for a in steps] for r in (disc - reach_in, disc + reach_out) for x in (deep, deep + height)}
    low, high, far = disc - reach_in, disc + reach_out, deep + height
    for k in range(len(steps) - 1):
        for a, b in (((low, far), (high, far)), ((low, deep), (low, far)), ((high, deep), (high, far))):
            quad([corner[a][k], corner[a][k + 1], corner[b][k + 1], corner[b][k]], core, black)
    for k in (0, -1):
        quad([corner[(low, deep)][k], corner[(low, far)][k], corner[(high, far)][k], corner[(high, deep)][k]], core, black)
quad(ring(BACK, BEAD), (1, 0, 0), black)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3 and f[done]])
print(f'rim: {len(old)} triangles replaced by {len(bm.faces) - before}')
bm.to_mesh(wheel.data)
bm.free()
wheel.data.set_sharp_from_angle(angle=0.6)
for ref in bpy.data.collections['Reference'].objects:
    if ref.name.startswith('wheel'):
        ref.data = wheel.data  # the mirrored ones are mirrored by their scale
bpy.data.orphans_purge(do_recursive=True)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
