"""
Rebuilds the Hoshi 2.0 4WD's hatch under the wing, the deck between the rear screen and the hatch's rear face, as
patches of few polygons, and carries the wing down onto it, and saves the file. Run once, after lamp_corners.py
and before blender/hidden.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/deck.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py
for the method.

The deck was still the converted mesh: 160 lumpy triangles, the stump of the stay that holds the wing's blade up
in the middle, and under each end of the wing the stump of its leg, a thin wall open at the top where the loose
part 'wing' was cut off level (y = 0.545). The source has the wing on it, which hides the deck from above.

So the deck is laid the way the Sora 2.0 Turbo's boot lid was (the meshy-patch skill: a part in the way), in three
moves:

1. The wing is taken off the source, for these fits only: the triangles of its blade, picked as convert.py
   picks the loose part (BLADE). What is left of it, the stay's post and the legs' walls under the cut, stands off
   the deck and is left out by the fit.
2. The deck is fitted as if the wing were not there: one patch across the car seen from above, from the rear
   screen's lower edge (read off the model) to the upper edge of the hatch's rear face (tail.py's patch, measured
   on the model), pinned to both. Its ends are free: they run 5 mm outside where the legs' inner walls come down.
   Under each leg the source has nothing to fit: there a strip is ruled from the deck's end up to the wing
   end's upper edge (wing_feet.py's patch), pinned to all it meets. Behind the strip the wing's end turns down
   into its rear face, too steep to see from above: what is left open there, between the strip, the wing end's
   patch and the rear face's upper edge, gets one face on the corners of their edges, as the Sora's stumps did.
   What the hatch had there before goes.
3. The wing is put back by carrying it down: the corners of its open edges that stood on the stumps are moved
   straight down to DOWN under the deck, so the blade's underside runs down into the legs' inner walls, which
   the source has leaning in under the blade. The Sora's wing went to one height under all it stood on. Here
   the corners along the wing end's upper edge stay, since the hatch's patches meet the wing there, and the
   corners at the rear, which hang out behind the hatch's upper edge, go to the nearest point of that edge
   instead: straight down they would hang in the air behind the hatch. So each end's rear face runs from
   the blade's rear edge down and forwards to the hatch, as the source's does.

With the wing fallen off, the hatch is the deck with a ramp up to each wing end's edge.
"""

import math
import os
import sys
from collections import Counter

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_point_line

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import WING_END  # noqa: E402
from hoshi_patch import fit, inside, load, nearest  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

BLADE = (-1.85, 0.545)  # the wing on the source: behind this z and above this y, as convert.py's WING
# The upper edge of the hatch's rear face, the left half from the middle out, car (x, z), and on round the wing
# end's rear face to the foot of the wing end's patch.
REAR = [(0, -2.187), (0.066, -2.188), (0.138, -2.183), (0.228, -2.181), (0.272, -2.176), (0.305, -2.175),
        (0.351, -2.172), (0.41, -2.171), (0.435, -2.167), (0.489, -2.163), (0.537, -2.157), (0.56, -2.1526)]
REAR_CORNER = [(0.574, -2.15), (0.607, -2.141), (0.61, -2.135), (0.622, -2.121)]
SCREEN_END = 0.541  # the rear screen's lower edge is the deck's front edge out to this x
FRAME_TIP = [(0.56, -1.9), (0.567, -1.938)]  # the hatch's frame behind the screen's corner: its rear tip's inner edge
UPPER_Y = [(0.49, 0.491), (0.537, 0.48), (0.574, 0.471), (0.607, 0.464), (0.622, 0.465)]  # that edge's height, (x, y)
GAP = 0.008  # a patch's edge this near a neighbour's is meant to lie on it
DOWN = 0.01  # how far under the hatch the wing's edge goes
ON = 0.006  # a corner of the wing's edge this near the hatch is on it already
STAND = 0.1  # and one with the hatch no further than this under it stands on the hatch

source = load(args[0])
at = source[0][source[1]].mean(axis=1)  # Blender X = x, Y = -z, Z = y
bare = source[0], source[1][~((-at[:, 1] < BLADE[0]) & (at[:, 2] > BLADE[1]))]

lid = bpy.data.objects['body_bootlid']
assert lid.matrix_world.is_identity
paint, glass = ([m.name for m in lid.data.materials].index(colour) for colour in ('paint', 'glass'))
bm = bmesh.new()
bm.from_mesh(lid.data)
# The rear screen's lower edge, the left half from the middle out.
screen = sorted({(round(v.co.x, 5), round(-v.co.y, 5)) for e in bm.edges
                 if sum(f.material_index == glass for f in e.link_faces) == 1
                 for v in e.verts if -v.co.y < -1.9 and -1e-4 < v.co.x < SCREEN_END})
was = bm.faces.layers.int.new('was')  # what the hatch has before the patches
for f in bm.faces:
    f[was] = 1
bm.to_mesh(lid.data)
bm.free()


def mirrored(line):
    """A line of the left half from the middle out, as the line across the car from right to left."""
    return [(-x, z) for x, z in line[:0:-1]] + list(line)


def right(line):
    return [(-x, z) for x, z in line]


def onto(p, a, b):
    """The point of the piece from a to b nearest p."""
    at, share = intersect_point_line(p, a, b)
    return a if share < 0 else b if share > 1 else at


def sharp(line, corner):
    """A line with a point 2 mm either side of one of its corners, which keeps the rounding off it."""
    a, b, c = (np.array(line[corner + k]) for k in (-1, 0, 1))
    near = [tuple(b + 0.002 * (p - b) / np.linalg.norm(p - b)) for p in (a, c)]
    return list(line[:corner]) + [near[0], line[corner], near[1]] + list(line[corner + 1:])


front = [(0.0, screen[0][1])] + screen[1:] + FRAME_TIP[:1]
end = sharp([REAR[-1], FRAME_TIP[1], FRAME_TIP[0]], 1)  # the deck's left end, from the rear forwards
deck = [mirrored(REAR), end, mirrored(front)[::-1], right(end)[::-1]]
# Under the left leg: the deck's end, the frame's tip, the wing end's upper edge and across behind it.
strip = [[REAR[-1], FRAME_TIP[1]], [FRAME_TIP[1], WING_END[0]], WING_END, [WING_END[-1], REAR[-1]]]
corner = [REAR[-1], WING_END[-1]] + REAR_CORNER[::-1]  # what is left open behind it


def cleared():
    """Takes out what the hatch had before the patches inside their outlines; gives how many triangles."""
    bm = bmesh.new()
    bm.from_mesh(lid.data)
    was = bm.faces.layers.int['was']
    centre = np.array([(f.calc_center_median().x, -f.calc_center_median().y) for f in bm.faces])
    area = np.zeros(len(centre), bool)
    for outline in [[p for line in deck for p in line[:-1]], [p for line in strip for p in line[:-1]], corner]:
        area |= inside(np.array(outline, float), centre) | inside(np.array(right(outline), float), centre)
    # A stump's rear wall leans back over the hatch's rear face, outside the outlines: it rises from that face's
    # upper edge, where the face itself falls away.
    behind = [WING_END[-1][1] - 0.005 > -c.y > -2.2 and 0.52 < abs(c.x) < 0.6
              and c.z > np.interp(abs(c.x), *zip(*UPPER_Y)) + 0.004 for c in (f.calc_center_median() for f in bm.faces)]
    # Not what lies under the deck along its rear edge: the handle's pocket in the hatch's rear face reaches in there.
    under = (nearest(centre, np.array(mirrored(REAR)), closed=False)[0] < 0.015) & (
        np.array([f.calc_center_median().z for f in bm.faces]) < BLADE[1] - 0.02)
    gone = [f for f, hit, wall, low in zip(bm.faces, area, behind, under) if (hit and not low or wall) and f[was]]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(lid.data)
    bm.free()
    return len(gone)


# The old deck goes first, with the stumps on it: a pinned side takes the height of what stands beside it, and
# the stumps' tops are further from the patches than those reach (which is kept short, for the pocket under the
# rear edge). What their cuts leave inside goes after.
old = cleared()
fit(bare, 'deck under the wing', 'body_bootlid', 'paint', 'top', deck, mirror=True, detail=0.015, margin=0,
    pin=(0, 2), even=1, thin=True, reach=0.015)
for tag, sign in (('L', 1), ('R', -1)):
    fit(None, f'under the wing\'s leg {tag}', 'body_bootlid', 'paint', 'top',
        [[(sign * x, z) for x, z in line] for line in strip], pin=(0, 1, 2), even=1, reach=0.03, limit=30)
print(f'{old + cleared()} triangles of the old deck and the stumps on it taken out')

shell = bpy.data.objects['body']
assert shell.matrix_world.is_identity


def here(p):
    """Whether a Blender point is on the hatch under the wing or beside it."""
    return abs(p.x) < 0.7 and -2.22 < -p.y < -1.85 and p.z > 0.42


bm = bmesh.new()
bm.from_mesh(lid.data)
was = bm.faces.layers.int['was']
# A pinned side takes its height 2 mm beyond the neighbour's edge, which is some millimetres lower where the
# neighbour falls away from that edge. So the corners of the patches' open edges that are within GAP of a
# neighbour's open edge, the hatch's or the shell's, are moved onto it.
seams = [[v.co.copy() for v in e.verts] for e in bm.edges
         if e.is_boundary and e.link_faces[0][was] and all(here(v.co) for v in e.verts)]
seams += [[shell.data.vertices[i].co.copy() for i in pair] for pair, n in Counter(
    tuple(sorted(key)) for p in shell.data.polygons for key in p.edge_keys).items()
    if n == 1 and all(here(shell.data.vertices[i].co) for i in pair)]
joined = 0
for v in bm.verts:
    if v.is_boundary and here(v.co) and not any(f[was] for f in v.link_faces):
        to = min((onto(v.co, a, b) for a, b in seams), key=lambda at: (at - v.co).length)
        if 1e-4 < (to - v.co).length < GAP:
            v.co = to
            joined += 1
print(f'{joined} corners of the patches\' edges moved onto the neighbours\' edges')
# The wing end's rear face under the cut: one face on the corners of the edges round what is left open, the
# hatch's and the shell's. (The two sides are not each other's mirror images there by some millimetres.)
for sign in (1, -1):
    edge = [v.co.copy() for v in bm.verts if v.is_boundary and v.co.z > 0.44] + [p for seam in seams for p in seam]
    on = nearest(np.array([(sign * p.x, -p.y) for p in edge]), np.array(corner))[0] < 0.006
    ring = [p for p, hit in zip(edge, on) if hit]
    x, z = np.mean([(p.x, -p.y) for p in ring], axis=0)
    ring.sort(key=lambda p: sign * math.atan2(-p.y - z, p.x - x))
    ring = [p for p, q in zip(ring, ring[-1:] + ring[:-1]) if (p - q).length > 0.003]
    face = bm.faces.new([bm.verts.new(p) for p in ring])
    face.normal_update()
    if face.normal.dot(Vector((sign * 0.3, 1, 1))) < 0:  # it faces up, rearwards and outwards
        face.normal_flip()
    face.material_index = paint
    face.smooth = True
    print(f'the wing end\'s rear face {"L" if sign > 0 else "R"}: one face on {len(ring)} corners')
    bmesh.ops.triangulate(bm, faces=[face])
bm.faces.layers.int.remove(was)
bm.to_mesh(lid.data)
hatch = BVHTree.FromBMesh(bm)
bm.free()

# The wing, carried down onto the hatch.
wing = bpy.data.objects['wing']
bm = bmesh.new()
bm.from_mesh(wing.data)
bm.transform(wing.matrix_world)
edge = [v for v in bm.verts if v.is_boundary and v.co.z < BLADE[1] + 0.02]
# A corner a millimetre from the next would stay beside it with a sliver's normal.
bmesh.ops.remove_doubles(bm, verts=edge, dist=0.003)
down = Vector((0, 0, -1))
carried = 0
upper = np.array(REAR + REAR_CORNER)  # the hatch's upper edge at the rear, the left half
for v in [v for v in bm.verts if v.is_boundary and v.co.z < BLADE[1] + 0.02]:
    if (hatch.find_nearest(v.co)[0] - v.co).length <= ON:
        continue
    to = hatch.ray_cast(v.co, down, STAND)[0]
    if to is None:
        # It hangs out behind the hatch: to the hatch just inside the nearest point of its upper edge.
        _, piece, share = nearest(np.array([[abs(v.co.x), -v.co.y]]), upper, closed=False)
        x, z = upper[piece[0]] + share[0] * (upper[piece[0] + 1] - upper[piece[0]])
        to = hatch.ray_cast(Vector((math.copysign(x, v.co.x), -z - 0.004, 1)), down)[0]
    v.co = to + DOWN * down
    carried += 1
print(f'{carried} corners of the wing\'s open edges carried down onto the hatch')
bm.transform(wing.matrix_world.inverted())
bm.to_mesh(wing.data)
bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
