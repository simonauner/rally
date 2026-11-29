"""
Replaces the tyre of a car's 'wheel' (its faces in the 'rubber' material) with a clean tyre turned about the axle,
for AI-generated wheels whose tyre is torn. The rim stays. Used by the cars' tyre.py scripts.

The wheel's local axes: X across (the axle), Y and Z round it, origin on the axle.
"""

import math

import bmesh
import bpy

SEGS = 36
# Half the section from the bead to the middle of the tread, as (x, r) scaled so the bulge is at x = 1 and r runs
# from 0 at the bead to 1 at the tread; mirrored for the other half. Measured on the Ljung's tyre where it was whole.
HALF = [(0.098, 0.19), (0.104, 0.215), (0.108, 0.245), (0.104, 0.272), (0.093, 0.289), (0.075, 0.297), (0.0, 0.298)]
HALF = [(x / 0.108, (r - 0.19) / 0.108) for x, r in HALF]


def replace(radius, half_width, bead, x0, round_rim=False):
    """A tyre of outer radius `radius`, its sidewalls bulging to half_width either side of x0, seated at r = bead.
    round_rim moves the rim's open edge (where the old tyre was) onto a circle at r = bead, for a rim that was
    told from the tyre by distance from the axle and so has a saw-toothed edge."""
    half = [(x * half_width, bead + r * (radius - bead)) for x, r in HALF]
    profile = half + [(-x, r) for x, r in reversed(half[:-1])]  # closed: the far bead joins the first point
    wheel = bpy.data.objects['wheel']
    rubber = [m.name for m in wheel.data.materials].index('rubber')
    bm = bmesh.new()
    bm.from_mesh(wheel.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == rubber], context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    if round_rim:
        for v in {v for e in bm.edges if len(e.link_faces) == 1 for v in e.verts}:
            r = math.hypot(v.co.y, v.co.z)
            if r > bead * 0.85:  # the edge that met the tyre, not holes in the middle of the rim
                v.co.y, v.co.z = v.co.y * bead / r, v.co.z * bead / r
    rings = [[bm.verts.new((x0 + x, r * math.cos(t), r * math.sin(t))) for x, r in profile]
             for t in (2 * math.pi * i / SEGS for i in range(SEGS))]
    n = len(profile)
    new = []
    for i in range(SEGS):
        a, b = rings[i], rings[(i + 1) % SEGS]
        for k in range(n):
            f = bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
            f.material_index = rubber
            f.smooth = True
            new.append(f)
    bmesh.ops.recalc_face_normals(bm, faces=new)
    bm.to_mesh(wheel.data)
    bm.free()
    wheel.data.set_sharp_from_angle(angle=0.7)
