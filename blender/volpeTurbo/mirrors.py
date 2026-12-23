"""Volpe door mirrors. Sections in millimetres, positive Y towards the rear."""
from math import cos, sin, pi

import bmesh
import bpy
from mathutils import Vector


def rounded(w, h, r):
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for j in range(4):
            angle = (i + j / 3) * pi / 2
            yield sx * (w - r) + r * cos(angle), sz * (h - r) + r * sin(angle)


def door_mirrors():
    for side, tag in ((1, 'L'), (-1, 'R')):
        obj = bpy.data.objects['mirror_' + tag]
        local = obj.matrix_world.inverted()
        mesh = obj.data
        bm = bmesh.new()

        def loft(sections):
            prev = None
            for material, points in sections:
                ring = [bm.verts.new(local @ (Vector((side*x, y, z)) / 1000)) for x, y, z in points]
                index = mesh.materials.find(material)
                if prev is None:
                    bm.faces.new(ring).material_index = index
                else:
                    for j in range(len(ring)):
                        bm.faces.new((prev[j-1], prev[j], ring[j], ring[j-1])).material_index = index
                prev = ring
            bm.faces.new(ring).material_index = index

        # Round the nose into a nearly straight belt, then turn the lip back
        # over a flat pane. The pane faces slightly in towards the driver.
        def shell(depth, width, height, radius):
            for u, v in rounded(width, height, radius):
                yield (880 + u - 0.06*v, -377 + depth + 0.24*u,
                       392 + v + (0.055 + v*0.0007)*u)

        loft([(mat, shell(*section)) for mat, section in [
            ('paint', (-101, 42, 18, 12)),
            ('paint', (-94, 65, 36, 20)),
            ('paint', (-78, 78, 46, 19)),
            ('paint', (-53, 84, 51, 15)),
            ('paint', (-12, 84, 52, 12)),
            ('paint', (-3, 82, 51, 11)),
            ('paint', (0, 79, 48, 10)),
            ('black', (0, 75, 44, 9)),
            ('black', (-6, 73, 42, 8)),
            ('glass', (-7, 71, 40, 7)),
        ]])

        # Flared rubber base follows the slope of the triangular window trim.
        def base(x, y, z, width, height):
            for u, v in rounded(width, height, 8):
                yield x - 0.24*v, y + u + 0.32*v + max(0, v) * (1 - u/width) * 0.32, z + v

        loft([('black', base(*s)) for s in [
            (741, -454, 390, 58, 55), (768, -454, 390, 56, 53),
            (784, -450, 388, 41, 40), (819, -445, 388, 32, 34),
        ]])
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
