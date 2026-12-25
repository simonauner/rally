"""Round driving lamps and outboard projectors from img-rally-head-lights."""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt


def fit_headlights():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        obj = bpy.data.objects['headlight_' + suffix]
        world = obj.matrix_world
        inv = world.inverted()
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        lip = bm.faces.layers.bool['lip']
        black = mesh.materials.find('black')
        skin = {f for f in bm.faces if not f[lip] and f.material_index == black}
        border = {l.vert: l.link_loop_next.vert for f in skin for l in f.loops
                  if sum(g in skin for g in l.edge.link_faces) == 1}
        # Retain the folded perimeter against the grille, bonnet and fender.
        start = min(border, key=lambda v: (world @ v.co).z)
        rim = [start]
        while border[rim[-1]] != start:
            rim.append(border[rim[-1]])
        keep = {v for a in rim for f in a.link_faces if f[lip] for v in f.verts}
        keep.update(rim)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if not f[lip]], context='FACES_ONLY')
        bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
        shade = bm.verts.layers.float_vector['shade']
        for v in rim:
            v[shade] = Vector((side*.14, -1, .05)).normalized()

        def vertex(x, h, depth):
            # All rings share the panel rake. Positive depth faces forward.
            d = 1710-.14*(x-540)-.05*(h-130)+depth
            return bm.verts.new(inv @ Vector((side*x*.001, -d*.001, h*.001)))

        def face(row, material, smooth=False):
            f = bm.faces.new(row if side == 1 else row[::-1])
            f.material_index = mesh.materials.find(material)
            f.smooth = smooth

        def band(a, b, material):
            for i in range(len(a)):
                face([a[i-1], a[i], b[i], b[i-1]], material, True)

        def ring(x, h, radius, depth, count=36):
            return [vertex(x+radius*cos(i*tau/count), h+radius*sin(i*tau/count), depth)
                    for i in range(count)]

        def cap(row, centre, material):
            for i in range(len(row)):
                face([row[i-1], row[i], centre], material, True)

        holes = []
        for x in (460, 616):
            outer = x == 616
            row = ring(x, 130, 73, 0)
            holes.append(row)
            for radius, depth, material in ((71, -4, 'black'), (69, -4, 'dark'),
                                             (67, -2, 'chrome'), (64, -3, 'dark'),
                                             (61, -6, 'chrome'), (60, -8, 'lamp')):
                nxt = ring(x, 130, radius, depth)
                band(row, nxt, material)
                row = nxt
            # Projector surround and convex optic vs. a deep open bowl
            # with a small bulb shield on the inboard driving lamp.
            profile = ([(37, -12), (34, -9), (29, -11), (26, -9), (19, -6)] if outer
                       else [(47, -24), (28, -35), (12, -39), (10, -24)])
            for radius, depth in profile:
                nxt = ring(x, 130, radius, depth)
                band(row, nxt, 'lamp')
                row = nxt
            cap(row, vertex(x, 130, -4 if outer else -21), 'lamp')
            glass = ring(x, 130, 66, -1)
            dome = ring(x, 130, 44, 4)
            band(glass, dome, 'lens')
            cap(dome, vertex(x, 130, 8), 'lens')

        # Vent openings follow the lower arcs and the gap between the rings.
        for outline in ([(516, 207), (513, 203), (535, 175), (541, 175), (563, 203), (560, 207)],
                        [(410, 39), (670, 39), (694, 60), (694, 82), (687, 85),
                         (673, 68), (650, 54), (628, 48), (604, 48), (581, 55),
                         (558, 69), (541, 91), (535, 91), (518, 69), (495, 55),
                         (472, 48), (448, 48), (425, 55), (406, 67), (398, 65), (398, 52)]):
            edge = [vertex(x, h, 0) for x, h in outline]
            net = [vertex(x, h, -6) for x, h in outline]
            holes.append(edge)
            band(edge, net, 'black')
            face(net, 'dark')

        # Constrain the four openings rather than drawing over the mask.
        verts = rim.copy()
        loops = []
        for hole in holes:
            loops.append(list(range(len(verts), len(verts)+len(hole))))
            verts.extend(hole)
        uv = [Vector((side*(world @ v.co).x, (world @ v.co).z))*1000 for v in verts]
        edges = [(a[i-1], a[i]) for a in loops for i in range(len(a))]
        out = delaunay_2d_cdt(uv, edges, [list(range(len(rim)))], 1, 1e-5)
        assert len(out[0]) == len(verts)
        for tri in out[2]:
            ids = [out[3][i][0] for i in tri]
            if any(all(i in loop for i in ids) for loop in loops):
                # The bottom opening is concave. Keep the mask in its bays.
                p = sum((uv[i] for i in ids), Vector((0, 0)))/3
                if any(sum((a.y > p.y) != (b.y > p.y) and
                           p.x < a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y)
                           for a, b in zip(poly, poly[1:]+poly[:1])) % 2
                       for poly in ([uv[i] for i in loop] for loop in loops)):
                    continue
            face([verts[i] for i in ids], 'black', True)
        mask = BVHTree.FromBMesh(bm)
        for x, h in ((397, 207), (391, 43), (676, 200), (697, 43)):
            hit = mask.ray_cast(inv @ Vector((x*.001*side, -1.85, h*.001)), (0, 1, 0))[0]
            offset = -(world @ hit).y*1000 - (1710-.14*(x-540)-.05*(h-130))
            a, b, c = [ring(x, h, r, depth+offset, 8) for r, depth in ((6, -3), (6, 3), (3, 4))]
            band(a, b, 'black')
            band(b, c, 'dark')
            face(a[::-1], 'black')
            face(c, 'black')
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
