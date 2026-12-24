"""Recessed wheel ducts on the Sora nose, based on img-front-detail and img-front-side."""
import bpy
import bmesh


def rebuild_front_ducts():
    mesh = bpy.data.objects['body_bumper_front'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    paint, black = (mesh.materials.find(n) for n in ('paint', 'black'))
    returns = []
    for side in (-1, 1):
        # Trace the actual join between the cast skin and the old folded return.
        local = [v for v in bm.verts if .78 < side*v.co.x < .90
                 and -1.69 < v.co.y < -1.525 and -.24 < v.co.z < -.065]
        rim = {v for v in local if {f.material_index for f in v.link_faces} == {black, paint}}
        start = min(rim, key=lambda v: v.co.y)
        order = [start]
        while True:
            nxt = next(loop.link_loop_next.vert for loop in order[-1].link_loops
                       if loop.face.material_index == black and loop.link_loop_next.vert in rim)
            if nxt == start:
                break
            assert nxt not in order
            order.append(nxt)
        assert len(order) == len(rim) == 22
        # The old well and the round stay are separate islands.
        seeds = [v for v in local if abs(side*v.co.x-.868)<.002 and abs(v.co.y+1.581)<.002
                 or abs(side*v.co.x-.875)<.002 and abs(v.co.y+1.560)<.002]
        seeds.extend(v for p in rim for f in p.link_faces if f.material_index == black
                     for v in f.verts if v not in rim)
        old = set(seeds)
        while seeds:
            p = seeds.pop()
            for e in p.link_edges:
                v = e.other_vert(p)
                if v not in rim and v not in old:
                    old.add(v)
                    seeds.append(v)
        assert len(old) == 22+14+8, len(old)
        bmesh.ops.delete(bm, geom=list(old), context='VERTS')

        def face(points, material):
            f = bm.faces.new(points)
            f.material_index = material
            returns.append(f)

        # Straighten the dent beside the wheel, then roll the painted edge
        # into the duct. Depth is measured along the car, in millimetres.
        def skin(d, z):
            u = d-1530
            return 894-.21*u-.00135*u*u+.075*(z+105)

        def vertex(d, z, inset):
            return bm.verts.new((side*(skin(d, z)-inset)/1000, -d/1000, z/1000))

        for v in order:
            d, z = -v.co.y*1000, v.co.z*1000
            if 1541 < d < 1568 and z < -190:
                z = min(z, -222+(1565-d)*.09)
            v.co = side*skin(d, z)/1000, -d/1000, z/1000
        # Fold the leading wall into a broad diagonal vane. Its narrow
        # groove, the blade and the return all share the opening perimeter.
        prev = order
        for scale, offset, relief, inset, mat in (
                (.975, 3, 5, -1, paint), (.95, 6, 7, -2, paint),
                (.925, 9, -2, -3, paint), (.90, 20, -2, -2, paint),
                (.875, 23, 1, 1, paint), (.835, 23, 16, 15, paint),
                (.78, 23, 52, 52, black)):
            ring = []
            for v in order:
                d, z = -v.co.y*1000, v.co.z*1000
                leading = max(0, min(1, (d-1546+.48*(z+72))/35))
                front = 1582 - .51*(z+72)
                straight = max(0, min(1, (d-front+5)/6))
                d += (front-d)*straight*min(1, offset/13)
                ring.append(vertex(1578+(d-1578)*scale-offset*leading,
                                   -159+(z+159)*scale, inset+(relief-inset)*leading))
            for i in range(len(order)):
                face((prev[i-1], prev[i], ring[i], ring[i-1]), mat)
            prev = ring
        centre = vertex(1578, -159, 53)
        for i in range(len(order)):
            face((prev[i-1], prev[i], centre), black)

    bm.faces.index_update()
    indices = [f.index for f in returns]
    bm.to_mesh(mesh)
    bm.free()
    for i in indices:
        mesh.attributes['lip'].data[i].value = True
    mesh.update()
