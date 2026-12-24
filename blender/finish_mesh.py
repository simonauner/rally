"""Finish selected cast parts at the game's millimetre precision, after fitting and centring."""
from collections import Counter

import bmesh
import bpy
from mathutils import Vector


def finish(*parts):
    bpy.context.view_layer.update()
    for name in parts:
        obj = bpy.data.objects[name]
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        basis = obj.matrix_world.to_3x3()
        mm = {v: tuple(round(x * 1000) for x in basis @ v.co) for v in bm.verts}

        # Two closed lengths of trim meeting end to end have two internal caps.
        # Require opposite winding, the same material and a continuation at the join.
        def span(e):
            return tuple(sorted(mm[v] for v in e.verts))

        incidence = Counter(span(e) for f in bm.faces for e in f.edges)
        seen, caps, seam = {}, set(), {}
        for f in bm.faces:
            key = f.material_index, tuple(sorted(mm[v] for v in f.verts))
            other = seen.get(key)
            if other and f.normal.dot(other.normal) < -0.999 and any(incidence[span(e)] >= 4 for e in f.edges):
                caps.update((f, other))
                for v in (*other.verts, *f.verts):
                    seam.setdefault(mm[v], set()).add(v)
            seen[key] = f
        if caps:
            bmesh.ops.delete(bm, geom=list(caps), context='FACES')
            # Join the two open ends. Split shading at the crease is kept by
            # the sharp edges of the original end rings.
            targets = {}
            for group in seam.values():
                verts = sorted((v for v in group if v.is_valid), key=lambda v: v.index)
                if len(verts) == 2:
                    verts[0].co = (verts[0].co + verts[1].co) * 0.5
                    targets[verts[1]] = verts[0]
            if targets:
                bmesh.ops.weld_verts(bm, targetmap=targets)

        # A tiny edge at a cast seam may round to one point. Weld only connected
        # ends, never independent layers of the lamp or the rolled panel edge.
        for e in list(bm.edges):
            if e.is_valid and mm[e.verts[0]] == mm[e.verts[1]]:
                a, b = e.verts
                bmesh.ops.weld_verts(bm, targetmap={b: a})

        # A triangle with three distinct, collinear samples needs the other
        # diagonal. Keep the outline and all original positions.
        for f in list(bm.faces):
            if not f.is_valid or len(f.verts) != 3:
                continue
            a, b, c = (Vector(mm[v]) for v in f.verts)
            if (b - a).cross(c - a).length_squared:
                continue
            edge = max(f.edges, key=lambda e: e.calc_length())
            assert edge.is_contiguous and all(g.material_index == f.material_index for g in edge.link_faces), name
            if not bmesh.utils.edge_rotate(edge, False):
                raise ValueError(f"{name}: cannot rotate collapsed triangle")
        bm.normal_update()
        bm.to_mesh(obj.data)
        bm.free()
