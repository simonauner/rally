"""Shorten the fans along window strips and folded paint edges in the game mesh."""
import bmesh
import bpy


def relax(bm):
    def quality(a, b, c):
        return (b - a).cross(c - a).length / max((b - a).length_squared, (c - a).length_squared, (b - c).length_squared)

    # Flip only convex, nearly flat pairs within one material. Keep creases intact.
    for _ in range(24):
        count = 0
        for edge in list(bm.edges):
            if not edge.is_valid or not edge.is_contiguous or not edge.smooth:
                continue
            f, g = edge.link_faces
            if f.material_index != g.material_index or f.normal.dot(g.normal) < .99:
                continue
            a, b = [v.co for v in edge.verts]
            c, d = [next(v.co for v in face.verts if v not in edge.verts) for face in (f, g)]
            old = min(quality(a, b, c), quality(a, b, d))
            if old > .08 or min(quality(c, d, a), quality(c, d, b)) < old * 1.05:
                continue
            if (a - c).cross(d - c).dot((d - c).cross(b - c)) <= 0:
                continue
            rotated = bmesh.utils.edge_rotate(edge, False)
            if rotated:
                for face in rotated.link_faces:
                    face.normal_update()
                count += 1
        if not count:
            break


def refine():
    for obj in bpy.data.collections['Export'].objects:
        if not obj.name.startswith(('body_door_', 'body_quarter_')) or 'paint' not in obj.data.materials:
            continue
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        paint = mesh.materials.find('paint')
        shade = bm.verts.layers.float_vector.get('shade')
        changed = False
        # Bisect both sides of each shared edge to avoid cracks. Stop after four passes
        # (a metre-long window edge becomes 62.5 mm), before export rounds to mm.
        for _ in range(4):
            bm.normal_update()
            relax(bm)
            edges = set()
            for face in bm.faces:
                if face.material_index != paint:
                    continue
                edge = max(face.edges, key=lambda e: e.calc_length())
                length = edge.calc_length()
                # Longest side over 75 mm and more than 50 times its altitude.
                if length > .075 and 100 * face.calc_area() < length ** 2:
                    edges.add(edge)
            if not edges:
                break
            changed = True
            bm.edges.index_update()
            for edge in sorted(edges, key=lambda e: (-e.calc_length(), e.index)):
                a, b = edge.verts
                faces = [(f, next(v for v in f.verts if v != a and v != b)) for f in edge.link_faces]
                _, mid = bmesh.utils.edge_split(edge, a, .5)
                for face, opposite in faces:
                    bmesh.utils.face_split(face, mid, opposite)
                if shade:
                    na, nb = a[shade].copy(), b[shade].copy()
                    mid[shade] = (na + nb).normalized() if na.length and nb.length else (0, 0, 0)
        if changed:
            bm.normal_update()
            relax(bm)
            bm.to_mesh(mesh)
            mesh.update()
        bm.free()
