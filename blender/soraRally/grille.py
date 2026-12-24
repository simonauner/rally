"""Intercooler and six louvres on the Sora II nose."""
from math import atan2

import bmesh
import bpy
from mathutils import Vector


def rebuild_grille():
    mesh = bpy.data.objects['body_grille'].data
    bm = bmesh.new()
    for name in ('paint', 'chrome', 'intercooler'):
        if name not in bpy.data.materials:
            bpy.data.materials.new(name).diffuse_color = (.12, .13, .14, 1)
        if mesh.materials.find(name) < 0:
            mesh.materials.append(bpy.data.materials[name])

    def vertex(x, depth, z):
        return bm.verts.new((x/1000, -depth/1000, z/1000))

    def face(vs, name):
        f = bm.faces.new(vs)
        f.material_index = mesh.materials.find(name)

    # A shallow arc across the opening. The core ends above the black
    # lower air passage. Keep the end of every rail behind the painted lip.
    def rail(z, proud=0):
        width = 352 - .09*(z-45)
        return [vertex(t*width, 1925 - 32*t*t + proud, z)
                for t in (-1, -.75, -.5, -.25, 0, .25, .5, .75, 1)]

    def band(low, high, name):
        for a, b, c, d in zip(low, low[1:], high, high[1:]):
            face((a, b, d, c), name)

    foot = rail(54)
    band(rail(26), foot, 'black')
    band(foot, rail(165), 'intercooler')
    for j in range(9):
        z = 56 + j*12
        lower, upper = rail(z-2, 8), rail(z+2, 8)
        band(rail(z-3), lower, 'black')
        band(lower, upper, 'chrome')
        band(upper, rail(z+3), 'dark')

    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    louvres()


def louvres():
    mesh = bpy.data.objects['body_bumper_front'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    black = mesh.materials.find('black')
    paint = mesh.materials.find('paint')
    for side in (-1, 1):
        for index, centre in enumerate((.385, .425, .464)):
            local = [v for v in bm.verts if abs(side*v.co.x-centre) < .0195
                     and .058 < v.co.z < .136 and v.co.y < -1.86]
            rim = [v for v in local if {f.material_index for f in v.link_faces} == {black, paint}]
            assert len(rim) >= 7, 'Changed front vent perimeter'
            # Follow and remove only the old black returns and backing plates.
            old = {v for v in local if all(f.material_index == black for f in v.link_faces)}
            bmesh.ops.delete(bm, geom=list(old), context='VERTS')
            rim.sort(key=lambda v: atan2((v.co.z-.098)/.033, (v.co.x-side*centre)/.009))
            # Round off the pointed ends and rake each slot outwards at
            # its foot. The outer louvres follow the rising bonnet line.
            z0 = .098 + .003*index
            depth = sum(v.co.y for v in rim)/len(rim)
            def section(v):
                t = (v.co.z-.098)/.033
                u = side*v.co.x-centre + t*.003
                return (0 if abs(t)>.97 else (1 if u>0 else -1), t)

            profile = [section(v) for v in rim]
            for v, (u, t) in zip(rim, profile):
                x = centre + .009*u - .006*t
                v.co = (side*x, depth + (x-centre)*.46 + .003*t, z0 + .035*t)
            prev = rim
            for inset, colour in ((.003, paint), (.012, paint), (.024, black)):
                ring = []
                for v, (u, t) in zip(rim, profile):
                    # A shallow ramp on one side, with a dark slit behind it.
                    offset = -.002*u - .007*min(1, inset/.012)
                    ring.append(bm.verts.new(v.co + Vector((side*offset, inset, -.003*t))))
                for i in range(len(ring)):
                    f = bm.faces.new((prev[i-1], prev[i], ring[i], ring[i-1]))
                    f.material_index = colour
                prev = ring
            middle = bm.verts.new(sum((v.co for v in prev), Vector())/len(prev))
            for i in range(len(prev)):
                bm.faces.new((prev[i-1], prev[i], middle)).material_index = black
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
