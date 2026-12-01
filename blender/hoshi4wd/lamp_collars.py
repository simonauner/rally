"""
Rebuilds the collar round each of the Hoshi 2.0 4WD's outer head lamps' lenses, and lays the bumper round it onto
the car's high-resolution source, and saves the file. Run once, after lamp_rims.py and before blender/hidden.py;
the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/lamp_collars.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead.

The lens (lamps.py) sits in a socket of the bumper's (bumpers.py): a hole in its surface, and in the hole a painted
wall down to a black floor. The hole's edge was drawn with 16 corners, 4 mm outside the lens's oval, and the cuts
of the patches round it had left it some 30, 2 to 7 mm outside: an angular collar of uneven width. And the bumper
was fitted without what stands off its own smooth shape, so round the lamp it bridged what the source has there:
it stood up to 2 cm over the source's scoop inside and below the lens, and up to 13 mm under the ledge beneath
it, and the wall down to the lens was up to 25 mm high where the source has a step of a few.

Everything is placed in the round view the bumper and the lens were drawn in (ends.py): (the angle round the
upright axis, y), with the radius from the axis as its height.

- The hole's edge becomes the lens's oval a little wider: its corners are moved out or in to GAP from the oval,
  those that end up closer than MERGE become one, and its edges that turn further than TURN round the oval are
  divided. GAP is measured along the source's surface. Over the lens that surface leans far back, and a gap as
  wide in the view, where it is a difference in height, would be three times as wide along it; so there the hole's
  edge comes as near the oval as LEAST in the view.
- The bumper's surface round the lamp has few corners, so its edges longer than LONGEST are divided there. Its
  corners are then moved along the radius onto the source: the hole's edge and all within NEAR of the oval all
  the way, and less from there out to FAR. The source's radius is the mean of the car's two sides. The corners
  on the bumper's seams against the bonnet and the wing stay, and so do the other sockets.
- The socket's old wall and floor go. The new wall runs from the hole's edge straight in along the radius to
  DEPTH inside the lens's rim, where a black floor closes it.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from ends import FRONT_AXIS, HEAD_LAMPS, socket  # noqa: E402
from hoshi_patch import inside, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

GAP, LEAST = 0.0025, 0.0008  # between the lens's oval and the hole's edge: along the surface, and at least in the view
MERGE, TURN = 0.008, math.radians(18)  # the hole's edge: corners closer become one, an edge turns no further round the oval
LONGEST = 0.05  # an edge of the bumper's surface round the lamp
NEAR, FAR = 0.035, 0.06  # outside the oval: all the way onto the source up to the first, nothing from the second
DEPTH = 0.02  # the floor, inside the lens's rim

a0, a1, y0, y1 = HEAD_LAMPS[1]
MIDDLE, HALF = np.array([np.radians((a0 + a1) / 2), (y0 + y1) / 2]), np.array([np.radians(a1 - a0) / 2, (y1 - y0) / 2])


def outside(at):
    """How far outside the lens's oval a point of the round view is, along the line from the oval's middle."""
    return np.hypot(*(at - MIDDLE)) * (1 - 1 / np.hypot(*((at - MIDDLE) / HALF)))


def radius(tree, at, sign):
    """The radius of what is seen from outside at a place in the round view, on the left side or the right."""
    out = Vector((sign * math.sin(at[0]), -math.cos(at[0]), 0))
    hit = tree.ray_cast(Vector((0, -FRONT_AXIS, at[1])) + 1.5 * out, -out)[0]
    return math.hypot(hit.x, hit.y + FRONT_AXIS) if hit else None


def rolled(at, r, sign):
    """The Blender point at a place in the round view and a radius."""
    return Vector((sign * r * math.sin(at[0]), -FRONT_AXIS - r * math.cos(at[0]), at[1]))


co, tris = load(args[0])
source = BVHTree.FromPolygons(co.tolist(), tris.tolist())


def level(at):
    """The source's radius at a place in the round view: the mean of the car's two sides."""
    return sum(radius(source, at, sign) for sign in (1, -1)) / 2


nose = bpy.data.objects['body_bumper_front']
assert nose.matrix_world.is_identity
paint, black = ([m.name for m in nose.data.materials].index(colour) for colour in ('paint', 'black'))
bm = bmesh.new()
bm.from_mesh(nose.data)  # Blender X = x, Y = -z, Z = y
before = len(bm.faces)
for tag, sign in (('L', 1), ('R', -1)):
    lamp = bpy.data.objects[f'headlight_{tag}']
    lens = BVHTree.FromPolygons([lamp.matrix_world @ v.co for v in lamp.data.vertices],
                                [list(p.vertices) for p in lamp.data.polygons])

    def at(p):
        return np.array([math.atan2(sign * p.x, -p.y - FRONT_AXIS), p.z])

    # The socket's old wall and floor: what the bumper has inside the socket's outline, a piece of its own.
    outline = np.array(socket(*HEAD_LAMPS[1], 16))
    tray = [f for f in bm.faces if f.calc_center_median().x * sign > 0
            and inside(outline, at(f.calc_center_median())[None])[0]]
    assert all(f in tray for g in tray for v in g.verts for f in v.link_faces), 'the tray shares corners'
    bmesh.ops.delete(bm, geom=tray, context='FACES')

    def near(v):
        return v.co.x * sign > 0 and outside(at(v.co)) < FAR

    # A flap or two of a few square millimetres hang on the hole's edge, each by an edge two other faces share.
    flaps = [f for f in bm.faces if near(f.verts[0]) and sum(e.is_boundary for e in f.edges) == 2
             and any(len(e.link_faces) > 2 for e in f.edges)]
    bmesh.ops.delete(bm, geom=flaps, context='FACES')

    def mouth():
        """The hole's edge, its corners in order round it: the open edge nearest the oval under the lens."""
        ring = [min((v for v in bm.verts if v.is_boundary and v.co.x * sign > 0 and v.co.z < MIDDLE[1]),
                    key=lambda v: outside(at(v.co)))]
        ring.append(next(e.other_vert(ring[0]) for e in ring[0].link_edges if e.is_boundary))
        while ring[-1] is not ring[0]:
            ring.append(next(v for v in (e.other_vert(ring[-1]) for e in ring[-1].link_edges if e.is_boundary)
                             if v is not ring[-2]))
        return ring[:-1]

    def onto_rim(v):
        """Moves a corner of the hole's edge to GAP outside the oval along the source, as near as LEAST in the view."""
        spoke = at(v.co) - MIDDLE
        spoke /= np.hypot(*(spoke / HALF))  # from the oval's middle to its edge
        along = spoke / np.hypot(*spoke)
        edge = rolled(MIDDLE + spoke, level(MIDDLE + spoke), sign)
        out = GAP
        for _ in range(3):
            to = MIDDLE + spoke + out * along
            v.co = rolled(to, level(to), sign)
            out = min(max(out * GAP / (v.co - edge).length, LEAST), GAP)

    def turn(v):
        """Where round the oval a corner is."""
        return math.atan2(*((at(v.co) - MIDDLE) / HALF))

    ring = mouth()
    was = len(ring)
    for v in ring:
        onto_rim(v)
    bmesh.ops.remove_doubles(bm, verts=ring, dist=MERGE)
    ring = mouth()
    turns = [abs(math.remainder(turn(a) - turn(b), math.tau)) for a, b in zip(ring, ring[1:] + ring[:1])]
    # Dividing an edge loses Python's hold on every corner, but not on the edges.
    for edge, turn in zip([bm.edges.get(pair) for pair in zip(ring, ring[1:] + ring[:1])], turns):
        if turn > TURN:
            bmesh.ops.subdivide_edges(bm, edges=[edge], cuts=math.ceil(turn / TURN) - 1)
    for v in mouth():
        onto_rim(v)

    divided = 0
    for _ in range(3):
        long = [e for e in bm.edges if not e.is_boundary and e.calc_length() > LONGEST
                and all(near(v) for v in e.verts) and all(f.material_index == paint for f in e.link_faces)]
        divided += len(long)
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    moved, most = 0, 0.0
    for v in bm.verts:
        if near(v) and not v.is_boundary and all(f.material_index == paint for f in v.link_faces):
            t = min(max((outside(at(v.co)) - NEAR) / (FAR - NEAR), 0), 1)
            r = math.hypot(v.co.x, v.co.y + FRONT_AXIS)
            move = (1 - t * t * (3 - 2 * t)) * (level(at(v.co)) - r)
            v.co = rolled(at(v.co), r + move, sign)
            moved, most = moved + 1, max(most, abs(move))

    # The wall, with corners of its own for the hole's edge to stay sharp, and the floor.
    ring = mouth()
    top = [bm.verts.new(v.co) for v in ring]
    low = []
    for v in ring:
        spoke = at(v.co) - MIDDLE
        rim = next(r for r in (radius(lens, MIDDLE + share * spoke, sign) for share in (0.97, 0.94, 0.9)) if r)
        low.append(bm.verts.new(rolled(at(v.co), rim - DEPTH, sign)))
    axis = sum((v.co for v in top), Vector()) / len(top)
    outwards = 2 * axis - sum((v.co for v in low), Vector()) / len(low)
    walls = [([top[i - 1], top[i], low[i], low[i - 1]], paint, axis) for i in range(len(ring))]
    for corners, colour, towards in walls + [(low, black, outwards)]:
        f = bm.faces.new(corners)
        f.normal_update()
        if f.normal.dot(towards - f.calc_center_median()) < 0:
            f.normal_flip()
        f.material_index = colour
        f.smooth = True
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    print(f'lamp collar {tag}: {len(flaps)} flaps taken off the hole\'s edge, which goes from {was} corners to {len(ring)}, {divided} of the surface\'s '
          f'edges divided, {moved} corners moved onto the source, {most * 1000:.1f} mm at most')
print(f'front bumper: {before} triangles before, {len(bm.faces)} after')
bm.to_mesh(nose.data)
bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
