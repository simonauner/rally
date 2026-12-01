"""
Replaces the Hoshi 2.0 4WD's head lamps' and tail lamps' lenses with patches of few polygons bent to fit the car's
high-resolution source, and saves the file. Run once, after pillars.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/lamps.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The lenses are drawn in the 'round' view, as the bumpers and the tail are (ends.py): (the angle from straight ahead
of or behind the axis in degrees, y). A lens is a loose part, so its old mesh is emptied here and the patches make
the new one.

- An outer head lamp's lens is the oval the old lens spanned, which its socket in bumpers.py is 4 mm wider than,
  bent to the source's dome.
- An inner head lamp is round and looks ahead out of a recess in the nose, as the real car's does; the source and
  the converted model have it lying back along the nose instead, where it shows as a tall oval. Its lens is a
  shallow dome ROUND across that leans back LEAN and is turned OUT (this nose slopes and sweeps back more than the
  real one, and a lens looking straight ahead would sit 12 cm deep), as far back as puts its nearest edge 5 mm
  inside the nose. Its socket's old tray is taken out of the nose, and from the socket's edge a painted tunnel
  runs back along the way the lens looks to a black plate behind it, which leaves a ledge under the lamp.
- A tail lamp's lens fills the opening the panels round it leave (tail.py, bumpers.py and the quarter panel's rear
  edge), 2 mm in from their edges, as the three fields the source divides it into: two red ones and an amber one
  round the corner. The shell gets a black backing of the same outline, in place of the old mesh's
  crumpled one, and the lens stands 4 mm in front of it.

The fog lamps and the indicators stay as they were.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from ends import FRONT_AXIS, HEAD_LAMPS, REAR_AXIS, socket, unrolled  # noqa: E402
from hoshi_patch import fit, inside, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]


def oval(a0, a1, y0, y1):
    """The oval from degrees a0 to a1 and heights y0 to y1, as four sides: a quarter of it each."""
    turn = np.radians(np.arange(45, 406, 15))
    points = list(zip(np.radians((a0 + a1) / 2 + (a1 - a0) / 2 * np.cos(turn)),
                      (y0 + y1) / 2 + (y1 - y0) / 2 * np.sin(turn)))
    return [points[6 * i:6 * i + 7] for i in range(4)]


def right(outline):
    return [[(-a, y) for a, y in line] for line in outline]


ROUND, DOME = 0.156, 0.012  # the inner lens: across, and its bulge
LEAN, OUT = math.radians(25), math.radians(12)  # leaning back, and turned out from straight ahead


def round_lamp(tag, sign):
    """The inner head lamp on one side: its tunnel and back plate in the nose, and its lens."""
    nose = bpy.data.objects['body_bumper_front']
    slots = [m.name for m in nose.data.materials]
    bm = bmesh.new()
    bm.from_mesh(nose.data)

    def unroll(p):  # Blender points as the round view has them
        return np.column_stack([np.arctan2(p[:, 0], -p[:, 1] - FRONT_AXIS), p[:, 2]])

    # The socket's old tray: what the nose has inside the socket's outline. The hole's edge is left.
    outline = np.array([(sign * a, y) for a, y in socket(*HEAD_LAMPS[0], 12)])
    middle = outline.mean(axis=0)
    tray = inside(outline, unroll(np.array([f.calc_center_median() for f in bm.faces])))
    bmesh.ops.delete(bm, geom=[f for f, t in zip(bm.faces, tray) if t], context='FACES')
    edge = [v for v in bm.verts if v.is_boundary]
    at = unroll(np.array([v.co for v in edge])) - middle
    near = np.hypot(at[:, 0] / np.ptp(outline[:, 0]), at[:, 1] / np.ptp(outline[:, 1])) < 0.55
    mouth = [edge[i] for i in sorted(np.flatnonzero(near), key=lambda i: np.arctan2(at[i, 1], at[i, 0]))]
    assert len(mouth) >= 8, len(mouth)

    # The lens's plane, in Blender's frame (the car's front is towards -Y): it looks along `ahead`, and `back` is
    # how far along that it is from the origin.
    ahead = Vector((sign * math.sin(OUT) * math.cos(LEAN), -math.cos(OUT) * math.cos(LEAN), math.sin(LEAN)))
    across = Vector((0, 0, 1)).cross(ahead).normalized()
    up = ahead.cross(across)
    back = min(v.co.dot(ahead) for v in mouth) - 0.005
    deep = (max(v.co.dot(ahead) for v in mouth) - back) * 1000

    def behind(p, gap):  # from a point along the way the lens looks to `gap` behind its plane
        return p + (back - gap - p.dot(ahead)) * ahead

    hub = behind(sum((v.co for v in mouth), Vector()) / len(mouth), 0)

    def face(corners, colour, towards):
        f = bm.faces.new(corners)
        f.normal_update()
        if f.normal.dot(towards - f.calc_center_median()) < 0:
            f.normal_flip()
        f.material_index = slots.index(colour)

    far = [bm.verts.new(behind(v.co, 0.005)) for v in mouth]
    plate = bm.verts.new(hub - 0.005 * ahead)
    for i in range(len(mouth)):
        j = (i + 1) % len(mouth)
        face([bm.verts.new(mouth[i].co), bm.verts.new(mouth[j].co), far[j], far[i]], 'paint', hub)  # the tunnel
        face([far[i], far[j], plate], 'black', hub + ahead)  # the plate behind the lens
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(nose.data)
    bm.free()

    lamp = bpy.data.objects[f'headlight_{tag}']
    local = lamp.matrix_world.inverted()
    bm = bmesh.new()
    bm.from_mesh(lamp.data)
    spokes = [math.cos(t) * across + math.sin(t) * up for t in (i * math.pi / 8 for i in range(16))]
    rings = [[bm.verts.new(local @ (hub + share * ROUND / 2 * spoke + bulge * ahead)) for spoke in spokes]
             for share, bulge in ((1, 0), (0.6, 0.8 * DOME))]
    top = bm.verts.new(local @ (hub + DOME * ahead))
    for i in range(16):
        j = (i + 1) % 16
        for corners in ([rings[0][i], rings[0][j], rings[1][j], rings[1][i]], [rings[1][i], rings[1][j], top]):
            f = bm.faces.new(corners)
            f.normal_update()
            if f.normal.dot(local.to_3x3() @ ahead) < 0:
                f.normal_flip()
            f.material_index = [m.name for m in lamp.data.materials].index('lamp')
            f.smooth = True
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(lamp.data)
    bm.free()
    print(f'inner head lamp {tag}: a round lens {ROUND * 1000:.0f} mm across, up to {deep:.0f} mm inside the nose')


LOW = 0.209  # the tail lamp's lower edge
TOP = [(21.1, 0.376), (25, 0.373), (30, 0.368), (35, 0.368), (37.4, 0.364), (40, 0.358), (45, 0.346), (50, 0.321),
       (52, 0.297)]
INNER = [(21.1, 0.376), (21.1, 0.36), (20.5, 0.31), (20.1, 0.27), (20.3, 0.24), (21, LOW)]  # downwards
OUTER = [(52, LOW), (52.6, 0.25), (52.5, 0.28), (52, 0.297)]  # upwards
# The lamp's fields, from the middle of the car outwards, as the source divides them: where each begins and its colour.
FIELDS = (21.1, 'tail'), (28.25, 'tail'), (37.4, 'amber'), (52, None)


def top(a):
    return float(np.interp(a, [p[0] for p in TOP], [p[1] for p in TOP]))


def field(a0, a1):
    """The tail lamp's lens from degrees a0 to a1, round it from its lower inner corner."""
    return [unrolled((INNER[-1][0] if a0 == INNER[0][0] else a0, LOW), (a1, LOW)),
            unrolled(*(OUTER if a1 == OUTER[0][0] else [(a1, LOW), (a1, top(a1))])),
            unrolled((a1, top(a1)), *[p for p in TOP[::-1] if a0 < p[0] < a1], (a0, top(a0))),
            unrolled(*(INNER if a0 == INNER[0][0] else [(a0, top(a0)), (a0, LOW)]))]


BACKING = [unrolled(INNER[-1], OUTER[0]), unrolled(*OUTER), unrolled(*TOP[::-1]), unrolled(*INNER)]

source = load(args[0])
lens = dict(detail=0.015, margin=0, thin=True, tolerance=0.002)
for tag, side in (('L', list), ('R', right)):
    for part in (f'headlight_{tag}', f'taillight_{tag}'):
        bpy.data.objects[part].data.clear_geometry()
    round_lamp(tag, 1 if tag == 'L' else -1)
    fit(source, f'outer head lamp {tag}', f'headlight_{tag}', 'lamp', 'round', side(oval(*HEAD_LAMPS[1])),
        pivot=FRONT_AXIS, **lens)
    fit(source, f'tail lamp {tag}, backing', 'body', 'black', 'round', side(BACKING), side=-1, pivot=REAR_AXIS,
        reach=0.04, **lens | dict(tolerance=0.003))
    for n, ((a0, colour), (a1, _)) in enumerate(zip(FIELDS, FIELDS[1:]), 1):
        fit(source, f'tail lamp {tag}, field {n}', f'taillight_{tag}', colour, 'round', side(field(a0, a1)), side=-1,
            pivot=REAR_AXIS, proud=0.004, **lens)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
