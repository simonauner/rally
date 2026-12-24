"""Wrap the rear lenses around the original openings, retaining the breakaway pivots."""
import bmesh
import bpy
import numpy as np
from mathutils import Vector


def rebuild_taillights():
    for side, tag in ((1, 'L'), (-1, 'R')):
        obj = bpy.data.objects['taillight_' + tag]
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        verts = list(bm.verts)
        shade = bm.verts.layers.float_vector['shade']
        # The outer loop is the only one reaching the bottom of the unit.
        rim = [min((v for v in verts if v.is_boundary), key=lambda v: v.co.z)]
        while True:
            nxt = [e.other_vert(rim[-1]) for e in rim[-1].link_edges
                   if e.is_boundary and e.other_vert(rim[-1]) not in rim]
            if not nxt:
                break
            rim.append(nxt[0])

        # Project diagonally so even the wrap onto the flank is single valued.
        axes = np.array([[.8*side, -.6, 0], [0, 0, 1], [.6*side, .8, 0]])
        u, v, depth = (np.array([p.co[:] for p in verts]) @ axes.T).T * 10
        powers = [(i, j) for i in range(6) for j in range(6-i)]
        basis = np.array([u**i*v**j for i, j in powers]).T
        coef = np.linalg.lstsq(basis, depth, rcond=None)[0]

        def lens(x, z):
            h = dx = dz = 0.
            for c, (i, j) in zip(coef, powers):
                h += c*x**i*z**j
                if i:
                    dx += c*i*x**(i-1)*z**j
                if j:
                    dz += c*j*x**i*z**(j-1)
            normal = Vector(np.array([-dx, -dz, 1]) @ axes).normalized()
            return h, normal

        # Inset the glazing within the seal. Use one surface on both sides
        # of the red/clear split so their duplicated vertices coincide.
        original = {p: p.co.copy() for p in rim}
        for p, x, z, d in zip(verts, u, v, depth):
            a, b = .957*x, .933*z
            h, normal = lens(a, b)
            delta = d - lens(x, z)[0]
            p.co = Vector(np.array([a, b, h + .55*delta + .035]) @ axes / 10)
            p[shade] = normal

        outer = [bm.verts.new(original[p]) for p in rim]
        bevel = [bm.verts.new(original[p].lerp(p.co, .62)) for p in rim]
        for p, q in zip(rim, bevel):
            q.co -= Vector(p[shade])*.002
        for row, inner, mat in ((outer, bevel, 'black'), (bevel, rim, 'tail')):
            for i in range(len(row)):
                f = bm.faces.new((row[i-1], row[i], inner[i], inner[i-1]))
                f.material_index = mesh.materials.find(mat)
                f.smooth = True
                f.normal_update()
                if f.normal.dot(Vector(rim[i][shade])) < 0:
                    f.normal_flip()
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
