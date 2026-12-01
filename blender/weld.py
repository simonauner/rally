"""
Welds a car's fitted patches (blender/patch.py) to each other where they lie close, and saves the file. Run once
per car, after the last patch is laid and before blender/reduce.py; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/weld.py

Between two patches a strip of the old mesh is left: the panel gap, a panel's shoulder, a post. It is as lumpy and
as dense as the source, and it cannot be thinned, since its points are all on open edges. Joining it to the
patches point by point only spreads its lumps into their edges. Here it is replaced: where two patches' edges run
side by side within REACH, a new surface is laid straight from one to the other, with the patches' own points and
no others, and the old triangles under it are taken away.

The two edges are closed like a zip: from where they start to run together, the next triangle goes to whichever
side gives the shorter line across. A triangle is laid only where the old mesh lies within DEPTH of it, so
nothing is closed that was open in the source (a vent between its slats) and no corner is cut; it takes the
colour of the old mesh under it. Old triangles are taken away only right under the new surface, so where a
triangle was not laid the old mesh still shows.

Two patches drawn to the same line are left as they are: there is no old mesh between them. Joined, a detail's
patch (a bonnet's scoop) would share its points with the panel round it and lose its sharp edges.
"""

import bmesh
import bpy
from mathutils.bvhtree import BVHTree
from mathutils.geometry import intersect_point_line
from mathutils.kdtree import KDTree

REACH = 0.03  # the widest strip that is closed
DEPTH = 0.008  # how far the old mesh may lie from the new surface
BESIDE = 0.003  # an old point this far to the side of the new surface is not under it


def islands(faces):
    """Each face's patch: the number of the piece of joined faces it is in."""
    number, count = {}, 0
    for first in faces:
        if first in number:
            continue
        number[first], stack = count, [first]
        while stack:
            for e in stack.pop().edges:
                for f in e.link_faces:
                    if f in faces and f not in number:
                        number[f] = count
                        stack.append(f)
        count += 1
    return number


def weld(obj):
    """Closes the strips between an object's patches; gives the triangles laid and the old ones taken away."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    patch = bm.faces.layers.int.get('patch')
    new = {f for f in bm.faces if f[patch]} if patch else set()
    old = [f for f in bm.faces if f not in new]
    if not new or not old:
        bm.free()
        return 0, 0
    # A window is left out: a triangle laid on its edge's points would share them, and the window, a few large
    # smooth triangles, would shade as if it were dented beside it.
    glass = {i for i, m in enumerate(obj.data.materials) if m.name == 'glass'}
    number = islands(new)
    # A patch's edge runs with the patch on its left: from each point on it to the next, and back.
    ahead, back, of = {}, {}, {}
    for e in bm.edges:
        if len(e.link_faces) == 1 and e.link_faces[0] in new and e.link_faces[0].material_index not in glass:
            loop = next(l for l in e.link_faces[0].loops if l.edge == e)
            start, end = loop.vert, loop.link_loop_next.vert
            ahead[start], back[end] = end, start
            of[start] = of[end] = number[e.link_faces[0]]
    points = list(of)
    near = KDTree(len(points))
    for i, v in enumerate(points):
        near.insert(v.co, i)
    near.balance()

    def across(v, to=None):
        """The nearest point on another patch's edge (on patch `to`'s, if given), if that edge is within REACH."""
        found = near.find(v.co, filter=lambda i: of[points[i]] != of[v] and to in (None, of[points[i]]))[1]
        if found is None:
            return None
        gaps = []
        for other in (ahead.get(points[found]), back.get(points[found])):  # a long edge's ends may both be far off
            if other:
                place, share = intersect_point_line(v.co, points[found].co, other.co)
                gaps.append((v.co - points[found].co.lerp(other.co, min(max(share, 0), 1))).length)
        return points[found] if gaps and min(gaps) < REACH else None

    partner = {v: across(v) for v in points}
    bm.verts.index_update()
    under = BVHTree.FromPolygons([v.co for v in bm.verts], [[v.index for v in f.verts] for f in old])
    laid, used = [], set()

    def lay(a, b, c, edge):
        """A triangle on the edge a-b of a patch, if the old mesh is under it and the edge is free."""
        hit = under.find_nearest((a.co + b.co + c.co) / 3, DEPTH)[2]
        if hit is not None and edge not in used:
            used.add(edge)
            laid.append(((a, b, c), old[hit].material_index))

    for first in points:
        other = partner[first] and of[partner[first]]
        before = partner.get(back.get(first))
        # Each pair of patches from one side, each stretch from its start.
        # shortcut: a patch with one neighbour all the way round has no start and is left; give it one when a
        # car has such a patch
        if other is None or of[first] > other or (before and of[before] == other):
            continue
        run = [first]
        while ahead.get(run[-1]) not in (None, first) and partner[ahead[run[-1]]] \
                and of[partner[ahead[run[-1]]]] == other and len(run) < len(points):
            run.append(ahead[run[-1]])
        # The other patch's edge runs the other way: from across the run's end to across its start.
        end, facing = across(run[0], other), [across(run[-1], other)]
        while facing[-1] is not end and ahead.get(facing[-1]) and len(facing) < len(points):
            facing.append(ahead[facing[-1]])
        if facing[-1] is not end:
            continue
        facing.reverse()
        i = j = 0
        while i < len(run) - 1 or j < len(facing) - 1:
            a, b = run[i], facing[j]
            on = j == len(facing) - 1 or (i < len(run) - 1 and
                                           (run[i + 1].co - b.co).length < (a.co - facing[j + 1].co).length)
            if on:
                lay(run[i + 1], a, b, (a, run[i + 1]))
                i += 1
            else:
                lay(b, facing[j + 1], a, (facing[j + 1], b))
                j += 1
    cover = bmesh.new()
    for corners, material in laid:
        cover.faces.new([cover.verts.new(v.co) for v in corners])
        if not bm.faces.get(corners):
            f = bm.faces.new(corners)
            f.material_index, f.smooth, f[patch] = material, True, 1
    over = BVHTree.FromBMesh(cover)
    cover.free()

    def covered(f):
        centre = f.calc_center_median()
        place, normal, _, depth = over.find_nearest(centre, DEPTH)
        return place is not None and ((centre - place) - (centre - place).dot(normal) * normal).length < BESIDE

    gone = [f for f in old if covered(f)] if laid else []
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    return len(laid), len(gone)


if __name__ == '__main__':
    parts = [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]
    before = sum(len(o.data.polygons) for o in parts)
    for part in parts:
        laid, gone = weld(part)
        if laid:
            print(f'{part.name}: {laid} triangles laid between patches for {gone} old ones')
    print(f'weld: {before} -> {sum(len(o.data.polygons) for o in parts)} triangles')
    bpy.ops.wm.save_mainfile()
