"""
Lowers the corner over each of the Hoshi 2.0 4WD's outer head lamps, where the bonnet, the front wing and the front
bumper meet, onto the car's high-resolution source, and saves the file. Run once, after lamp_seams.py and before
blender/hidden.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/lamp_corners.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead.

The crest between the bonnet and the wing was lowered onto the source up to the head lamp (crests.py), but not over
it: there the bonnet's corner, the wing's top edge and the strip between them (bonnet_sides.py) still stood up to
14 mm over the source, in a wedge 9 cm wide and as long, which the bumper's rim joined at its own height. The
source has no crest there: the shoulder runs evenly down to the lamp.

Under that crest the parts overlap. The bonnet's front corner is folded in under itself, and the bumper and the
wing each reach in under the bonnet with a tongue, 5 mm under the source where the bonnet stood 14 mm over it:
the fold showed as a pit in the bonnet's front edge.

No patch is laid again. What the three parts have within NEAR of AT is moved onto the nearest point of the source,
and less from there out to FAR. The source is the mean of the car's two sides. Corners at the same place get the
same move. A corner further than REACH from the source, or one of a black face, is not the surface's (the lamp's
socket, the liner under the wing) and stays.

An open edge that runs in under another part would leave that part's edge where it dives, and open a slit along
it. And a long open edge laid on the source by its ends alone sags under the corners a neighbour has along it. So
where a corner of an open edge lies on another open edge that moves, within TEE and further than END from its
ends, that edge is first of all divided there, with its new corner at the neighbour's. That goes for the seams
inside the shell too: the wing, the strip along the bonnet and the bumper's patches are not welded to each other.

Laid out on the source, the fold's faces and the wing's tongue face inwards, and so do slivers along the seams
whose corners the dividing moved across them. They are still seen from inside the car, so blender/hidden.py
leaves them: the surface's faces with a corner that moves and that then face against the source's normal go,
before what lies over what is looked for. (Not all three need move: the bonnet has a sliver from each front
corner to a corner 10 cm in on it.)

A corner that has another of the parts' faces over it stays under: it goes to UNDER beneath the source, or the
bumper's tongue would lie in the same surface as the bonnet over it. UNDER is more than a flat face of the bonnet
sags under the source's rounding. Over it means within COVER along the source's normal, from the corner and from
four points SIDE beside it, so that a corner on a neighbour's edge does not count, nor one just inside it: the
bonnet's front corner laps a few millimetres over its own edge, where the bumper's rim meets it, and with that
corner of the rim under, the seam there stood open in a wedge. The faces with all their corners under go too.

Run blender/crumbs.py with a tolerance of 0.2 mm after this. With its own 1 mm it takes corners out of either
side of a seam that now follows the source's rounding, and the seam opens by that much.
"""

import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_point_line, normal

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

AT = (0.705, 0.25, 1.585)  # where the three parts meet, car (|x|, y, z)
NEAR, FAR = 0.07, 0.10  # from it: all the way onto the source up to the first, nothing from the second
REACH = 0.02  # a corner further than this from the source is not the surface's
UNDER, COVER, SIDE = 0.004, 0.03, 0.006  # a covered corner: how far under the source, how far over and beside it
TEE, END = 0.003, 0.001  # a corner on an open edge: how near the edge, and how far from its ends at least

co, tris = load(args[0])
source = BVHTree.FromPolygons(co.tolist(), tris.tolist())
MIRROR = Vector((-1, 1, 1))
PARTS = [bpy.data.objects[name] for name in ('body', 'body_bonnet', 'body_bumper_front')]


def away(p):
    """How far a Blender point is from where the parts meet."""
    return (Vector((abs(p.x), p.z, -p.y)) - Vector(AT)).length  # Blender X = x, Y = -z, Z = y


def onto(p):
    """The source's nearest point to a Blender point, as the mean of the car's two sides."""
    return (source.find_nearest(p)[0] + source.find_nearest(p * MIRROR)[0] * MIRROR) / 2


def goal(p):
    """Where a corner at a Blender point goes: onto the source near where the parts meet, less further out."""
    t = min(max((away(p) - NEAR) / (FAR - NEAR), 0), 1)
    return p.lerp(onto(p), 1 - t * t * (3 - 2 * t))


def outwards(p):
    """The source's normal nearest a Blender point. The source faces up here."""
    out = source.find_nearest(p)[1]
    return out if out.z > 0 else -out


meshes, rims = [], []  # each part with where its corners go, and where the open edges have corners
for part in PARTS:
    assert part.matrix_world.is_identity
    paint = [m.name for m in part.data.materials].index('paint')
    bm = bmesh.new()
    bm.from_mesh(part.data)
    skin = [v for v in bm.verts if (onto(v.co) - v.co).length < REACH
            and all(f.material_index == paint for f in v.link_faces)]  # the corners of the surface, in their order
    rims += [v.co.copy() for v in skin if v.is_boundary and away(v.co) < 1.5 * FAR]
    meshes.append([part, bm, {v: goal(v.co) for v in skin if away(v.co) < FAR}, set(skin)])

for mesh in meshes:
    part, bm, to, skin = mesh
    before = len(to)
    for p in rims:
        for e in [e for e in bm.edges if e.is_boundary]:  # several may lie along each other
            a, b = e.verts
            if a not in to and b not in to:
                continue
            near, share = intersect_point_line(p, a.co, b.co)
            if (near - p).length < TEE and min((p - a.co).length, (p - b.co).length) > END and 0 < share < 1:
                v = bmesh.utils.edge_split(e, a, share)[1]
                v.co = p
                to[v] = goal(p)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    print(f'{part.name}: its open edges divided at {len(to) - before} corners that lie on them')
    folded = [f for f in bm.faces if any(v in to for v in f.verts) and all(v in to or v in skin for v in f.verts)
              and normal(*(to.get(v, v.co) for v in f.verts)).dot(outwards(f.calc_center_median())) < -0.5]
    bmesh.ops.delete(bm, geom=folded, context='FACES')
    mesh[2:] = {v: at for v, at in to.items() if v.is_valid}, len(folded)


def tree(bm):
    """What a part has, as it stands without the folds."""
    bm.verts.index_update()
    return BVHTree.FromPolygons([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces])


def covered(shell, p):
    """Whether a part has a face over a point and all round it, along the source's normal there."""
    out = outwards(p)
    across = out.cross(Vector((0, 1, 0))).normalized()
    along = out.cross(across)
    return all(shell.ray_cast(p + beside + 0.001 * out, out, COVER)[0] is not None
               for beside in (Vector(), SIDE * across, -SIDE * across, SIDE * along, -SIDE * along))


over = [(bm, tree(bm)) for part, bm, to, folded in meshes]
for part, bm, to, folded in meshes:
    under = {v for v in to if any(covered(shell, v.co) for other, shell in over if other is not bm)}
    most = max((at - v.co).length for v, at in to.items())
    for v, at in to.items():
        v.co = at - UNDER * outwards(at) if v in under else at
    below = [f for f in bm.faces if all(v in under for v in f.verts)]
    bmesh.ops.delete(bm, geom=below, context='FACES')
    print(f'{part.name}: {folded} folded faces taken out, {len(to)} corners over the lamps moved onto the source, by up '
          f'to {most * 1000:.1f} mm, {len(under)} of them under another part and {len(below)} faces with them')
    bm.to_mesh(part.data)
    bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
