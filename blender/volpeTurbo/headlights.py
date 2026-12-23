"""Fit Volpe's headlamps into the mask and add the four recessed fasteners per side."""
import math

import bmesh
import bpy
from mathutils import Vector


def fit_headlights():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        obj = bpy.data.objects['headlight_' + suffix]
        world = obj.matrix_world
        inv = world.inverted()
        mesh = obj.data
        # Both bowls sit too close to the grille. Leave the housing perimeter
        # in place and carry the glass, aperture and reflector together.
        for v in mesh.vertices:
            p = world @ v.co
            x = abs(p.x)
            if .379 < x < .690 and .034 < p.z < .202:
                p.x += side * .007
                v.co = inv @ p
        mesh.update()
        bm = bmesh.new()
        bm.from_mesh(mesh)
        for x, z in ((.402, .202), (.403, .043), (.679, .191), (.699, .044)):
            hit, centre, _, face = obj.ray_cast(inv @ Vector((x * side, -1.85, z)), Vector((0, 1, 0)))
            assert hit and mesh.polygons[face].material_index == mesh.materials.find('black')
            rings = []
            for radius, depth in ((.006, .002), (.006, -.002), (.003, -.003)):
                rings.append([bm.verts.new(centre + Vector((radius * math.cos(t), depth, radius * math.sin(t))))
                              for t in (j * math.pi / 3 for j in range(6))])
            for material, a, b in zip(('black', 'dark'), rings, rings[1:]):
                for i in range(6):
                    f = bm.faces.new((a[i-1], a[i], b[i], b[i-1]))
                    f.material_index = mesh.materials.find(material)
            bm.faces.new(rings[0][::-1]).material_index = mesh.materials.find('black')
            bm.faces.new(rings[-1]).material_index = mesh.materials.find('black')
        bm.to_mesh(mesh)
        mesh.update()
        bm.free()
