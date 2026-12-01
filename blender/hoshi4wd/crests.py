"""
Lowers the crests along the Hoshi 2.0 4WD's bonnet, where the bonnet meets the front wings, onto the car's
high-resolution source, and saves the file. Run once, after bonnet_sides.py and before blender/hidden.py; the .blend
is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/crests.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead.

The source has an evenly rounded shoulder there, falling outwards from the bonnet over the shut line and on down the
wing. The model had a ridge instead: the bonnet (panels.py), fitted from above, stayed flat out to its edge and
stood 10 to 17 mm over the source there, and the wing (side_panels.py), fitted from the side, came up to its top
edge too steeply and stood 4 to 9 mm over it. In between, |x| from 0.69 to 0.77, nothing was where the source is;
further in and further out the model lies within 2 or 3 mm of it.

No patch is laid again. The corners the bonnet, the wing's top, the strip between them (bonnet_sides.py) and the
cowl end's patch (cowl_ends.py) have in that band are moved straight up or down onto the source, all the way in
the band's middle and less towards its edges, so the surfaces on either side run into it without a kink. Corners
at the same place get the same height, so no step opens between the parts.

The patches have few corners there, though: a bonnet whose edge alone is lowered gets a flat chamfer 4 to 8 mm
under the source's rounding, and so does the wing. So the panels are first cut along the car at PLANES, one cut
in the bonnet and one in the wing, which gives the rounding a row of corners to bend at on either side of the shut
line.

The source's height at a corner is read outwards from it, 3 to 12 mm, as a line through its heights there carried
back to the corner; what lies 1.5 mm or more under that line is left out. So a corner on the shut line gets the
height of the shoulder just outside it, not of the groove. It is the mean of the car's two sides, which agree
within 3 mm: the model's bonnet differed by more than that from side to side.

Behind the bonnet's rear corner the source has the cowl's ditch, whose wall runs across the band from the bonnet's
corner out to the door's: RIDGE. The band ends there. In front of the ridge the bonnet's corner and the front end
of the cowl's end come down with the shoulder; behind it the cowl's end and the cowl end's patch stay as they
were, flat where the source has the ditch. Towards the front the band ends before the head lamp.

Along the ridge the surface bends along the car as well, within 3 cm, and an edge that runs past the bend in one
piece (the cowl's end is one, 11 cm long) would stand 7 mm off its neighbour's corners: there the edges are
divided into pieces of at most LONGEST first.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

ACROSS = (0.68, 0.70, 0.77, 0.79)  # |x|: nothing moves at the outer two, everything all the way between the inner two
FRONT = (1.50, 1.58)  # z: everything all the way up to the first, nothing from the second on
RIDGE = (0.70, 0.575), (0.76, 0.49)  # the ditch's wall, (|x|, z): from the bonnet's rear corner towards the door's
BEHIND = (0.005, 0.035)  # how far in front of the ridge nothing moves, and from where everything does
LONGEST, BEND = 0.02, 0.62  # an edge's length where the band ends at the ridge: behind this z
PLANES = {'body_bonnet': (0.71,), 'body': (0.775,)}  # |x| of the cuts along the car
OUT = np.arange(0.003, 0.0121, 0.0015)  # where the source is read, outwards from a corner
REACH = 0.025  # a corner further than this from the source is not the panel's


def ramp(at, low, high):
    """0 up to `low`, 1 from `high`, and an even S between."""
    t = min(max((at - low) / (high - low), 0), 1)
    return t * t * (3 - 2 * t)


def weight(x, z):
    """How much of the way onto the source a corner at (|x|, z) is moved."""
    (x0, z0), (x1, z1) = RIDGE
    ridge = z0 + (z1 - z0) * min(max((x - x0) / (x1 - x0), 0), 1)
    return ramp(x, *ACROSS[:2]) * (1 - ramp(x, *ACROSS[2:])) * ramp(z - ridge, *BEHIND) * (1 - ramp(z, *FRONT))


co, tris = load(args[0])
source = BVHTree.FromPolygons(co.tolist(), tris.tolist())


def level(x, z):
    """The source's height at (|x|, z): the mean of the two sides, read outwards and carried back; None if it has
    none there."""
    out, heights = OUT, []
    for step in out:
        hits = [source.ray_cast(Vector((sign * (x + step), -z, 2)), Vector((0, 0, -1)))[0] for sign in (1, -1)]
        if not all(hits):
            return None
        heights.append((hits[0].z + hits[1].z) / 2)
    heights, keep = np.array(heights), np.ones(len(out), bool)
    for _ in range(3):
        if keep.sum() < 3:
            break  # a lump on the source: the line through what was left before stands
        slope, at_corner = np.polyfit(out[keep], heights[keep], 1)
        keep = heights - (at_corner + slope * out) > -0.0015
    return at_corner


def height(x, z):
    hit = source.ray_cast(Vector((x, -z, 2)), Vector((0, 0, -1)))[0]
    return hit.z if hit else np.inf


for name, planes in PLANES.items():
    part = bpy.data.objects[name]
    assert part.matrix_world.is_identity
    bm = bmesh.new()
    bm.from_mesh(part.data)  # Blender X = x, Y = -z, Z = y
    before = len(bm.faces)
    for plane in planes:
        for sign in (1, -1):
            # The panel's own faces that the cut crosses: facing up, on the source, between the band's ends.
            faces = [f for f in bm.faces if f.normal.z > 0.2
                     and min(sign * v.co.x for v in f.verts) < plane < max(sign * v.co.x for v in f.verts)
                     for c in [f.calc_center_median()]
                     if RIDGE[1][1] < -c.y < FRONT[1] and abs(c.z - height(c.x, -c.y)) < REACH]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, dist=0.001, plane_co=(sign * plane, 0, 0), plane_no=(1, 0, 0))
    for e in list(bm.edges):
        if (e.calc_length() > LONGEST and any(f.normal.z > 0.2 for f in e.link_faces)
                and all(ACROSS[0] < abs(v.co.x) < ACROSS[3] and RIDGE[1][1] - 0.01 < -v.co.y < BEND
                        for v in e.verts)):
            bmesh.ops.subdivide_edges(bm, edges=[e], cuts=int(e.calc_length() / LONGEST))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    moved, most = 0, 0.0
    for v in bm.verts:
        w = weight(abs(v.co.x), -v.co.y)
        if w < 1e-3:
            continue
        onto = level(abs(v.co.x), -v.co.y)
        if onto is None or abs(onto - v.co.z) > REACH:
            continue  # the liner under the panel, or a corner the source has nothing for
        move = w * (onto - v.co.z)
        v.co.z += move
        moved, most = moved + 1, max(most, abs(move))
    print(f'{name}: {len(bm.faces) - before} triangles more from the cuts and the divided edges, {moved} corners moved onto the source, '
          f'{most * 1000:.1f} mm at most')
    bm.to_mesh(part.data)
    bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
