"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's window frames on the doors in volpeTurbo.blend, which the
AI-generated mesh left, and saves the file. Run once, after windows.py; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/frames.py

The frames are narrow black strips round the glass. Their inner edge, the glass's outline, zigzags: it is smoothed
as a line (each vertex towards its two neighbours along the outline, corners kept) and put back on the glass's
surface (fitted as windows.py does) at the edge's own median distance from it. The rest of each strip is then
relaxed between that edge and its outer edge, which is the door's seam with the body and stays put, as does
everything touching paint.
"""

import bmesh
import bpy
import numpy as np
from mathutils.kdtree import KDTree

DOORS = ('body_door_front_{}', 'body_door_rear_{}')
# A turn of the outline sharper than this (radians), measured over SPAN vertices each way so that the zigzag's own
# teeth don't count, is a corner and stays put.
CORNER = 1.0
SPAN = 2
ROUNDS = 15


def terms(y, z):
    return np.stack([y ** i * z ** j for i in range(4) for j in range(3)], 1)


def smooth_side(side):
    body = bpy.data.objects['body'].data
    seam = KDTree(len(body.vertices))
    for v in body.vertices:
        seam.insert(v.co, v.index)
    seam.balance()
    sign = 1 if side == 'L' else -1
    meshes = []
    for name in DOORS:
        me = bpy.data.objects[name.format(side)].data
        mats = [m.name for m in me.materials]
        bm = bmesh.new()
        bm.from_mesh(me)
        meshes.append((me, bm, mats.index('glass'), mats.index('black')))
    # The glass's surface, from the vertices inside the glass.
    inner = [v for _, bm, g, _ in meshes for v in bm.verts
             if not v.is_boundary and all(f.material_index == g for f in v.link_faces)]
    coef, *_ = np.linalg.lstsq(terms(np.array([v.co.z for v in inner]), np.array([-v.co.y for v in inner])),
                               np.array([abs(v.co.x) for v in inner]), rcond=None)

    def glass_x(vs):
        return terms(np.array([v.co.z for v in vs]), np.array([-v.co.y for v in vs])) @ coef

    moved = 0.0
    for _, bm, g, b in meshes:
        def kinds(v):
            return {f.material_index for f in v.link_faces}

        free = [v for v in bm.verts if b in kinds(v) and kinds(v) <= {g, b} and not v.is_boundary
                and seam.find(v.co)[2] > 1e-4]
        # The outline: edges between a glass face and a frame face.
        line = {v: [e.other_vert(v) for e in v.link_edges if {f.material_index for f in e.link_faces} == {g, b}]
                for v in free if g in kinds(v)}
        def walk(v, n):
            # SPAN steps along the outline from v through its neighbour n.
            for _ in range(SPAN - 1):
                if len(line.get(n, ())) != 2:
                    break
                v, n = n, next(w for w in line[n] if w is not v)
            return n

        edge = []
        for v, nb in line.items():
            if len(nb) != 2:
                continue
            a, c = (walk(v, n).co - v.co for n in nb)
            if a.length and c.length and np.pi - a.angle(c) < CORNER:
                edge.append(v)
        start = {v: v.co.copy() for v in free}
        for _ in range(ROUNDS):
            mid = {v: (line[v][0].co + line[v][1].co) / 2 for v in edge}
            for v in edge:
                v.co.y += 0.5 * (mid[v].y - v.co.y)
                v.co.z += 0.5 * (mid[v].z - v.co.z)
        # Back on the glass's surface, at the outline's own distance from it.
        rim = list(line)
        off = np.median(np.array([abs(v.co.x) for v in rim]) - glass_x(rim))
        for v, x in zip(rim, glass_x(rim)):
            v.co.x = (x + off) * sign
        # The strip between the outline and the seam.
        strip = [v for v in free if v not in line]
        for _ in range(ROUNDS):
            mean = {v: sum((e.other_vert(v).co for e in v.link_edges), v.co * 0) / len(v.link_edges) for v in strip}
            for v in strip:
                v.co += 0.5 * (mean[v] - v.co)
        moved = max([moved] + [(v.co - start[v]).length for v in free])
    print(f'side {side}: largest move {moved * 1000:.0f} mm')
    for me, bm, _, _ in meshes:
        bm.to_mesh(me)
        bm.free()
        me.update()
        me.set_sharp_from_angle(angle=0.7)


def main():
    smooth_side('L')
    smooth_side('R')
    bpy.ops.wm.save_mainfile()


main()
