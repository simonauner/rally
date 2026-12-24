"""Round clear front indicators from img-front-detail and img-front-side."""
from math import cos, sin, tau

import bpy
import bmesh
from mathutils import Vector


def rebuild_indicators():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        obj = bpy.data.objects['blinker_' + suffix]
        mesh = obj.data
        for name in ('dark', 'chrome', 'lens'):
            if mesh.materials.find(name) < 0:
                mesh.materials.append(bpy.data.materials[name])
        bm = bmesh.new()
        # The socket is aimed slightly more forward than the bumper corner.
        origin = Vector((side*.693, -1.855, -.045))
        tangent = Vector((side*.81, .586, 0)).normalized()
        axis = Vector((side*tangent.y, -abs(tangent.x), 0))
        local = obj.matrix_world.inverted()

        def vertex(x, z, depth):
            p = origin + (x*tangent + Vector((0, 0, z)) + depth*axis)/1000
            return bm.verts.new(local @ p)

        def face(points, material):
            f = bm.faces.new(points if side == 1 else points[::-1])
            f.material_index = mesh.materials.find(material)
            f.smooth = material == 'lens'

        def turn(profile, count=20):
            prev = None
            for radius, depth, material in profile:
                if radius:
                    row = [vertex(radius*cos(tau*i/count), radius*sin(tau*i/count), depth)
                           for i in range(count)]
                else:
                    centre = vertex(0, 0, depth)
                if prev:
                    for i in range(count):
                        end = [row[i], row[i-1]] if radius else [centre]
                        face([prev[i-1], prev[i]] + end, material)
                if radius:
                    prev = row

        # Hidden gasket, rolled bezel, recessed reflector and amber bulb.
        turn([(36, -11, None), (29, -2, 'black'), (27, 1, 'dark'),
              (24, 2, 'black'), (22, 1, 'chrome'), (21, -3, 'dark'),
              (16, -9, 'chrome'), (10, -12, 'dark'), (8, -6, 'amber'),
              (0, -4, 'amber')])
        turn([(23, 3.5, None), (20, 5, 'lens'), (14, 7, 'lens'), (0, 8, 'lens')])
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
