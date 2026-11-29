"""
Squares off the windscreen's outline and evens out the A pillars in henryTurbo4x4.blend and saves the file. Run once; the .blend is the source
after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/screen_outline.py

The glass is a colour field on the body. Its bottom edge ran at a constant height, and the body sweeps back
towards the A pillars, so from in front the edge bowed up into the corners; its top corners were rounded far
down the pillars, and its top edge followed the roof's curve. The real screen is a trapezoid whose top and bottom
edges look straight from in front. Here the faces round the screen are cut along four planes (the sides as
glass.py left them, and a top and a bottom that are level as seen from in front and above) and coloured glass
inside them and paint outside.

The front side windows' front edges were steeper than the screen's sides, so the A pillars widened towards the
roof. The body's faces near the pillar (the front doors carry the rest of the side windows) are cut along a
plane with the screen's side's slope (seen from the side), as far behind it as the pillar is wide at the roof,
and coloured glass behind it and paint in front.
"""

import math

import bmesh
import bpy
from mathutils import Vector

SIDE_K, SIDE_D = 0.49, 0.822  # the sides: |x| + SIDE_K y = SIDE_D, measured on the glass's edge
PITCH = math.radians(25)  # the top and bottom edges are level seen from this far above the front
# y cos(PITCH) - z sin(PITCH) of the edges: the bottom at the old edge's middle, the top a little above it
TOP, BOTTOM = 0.54, -0.05
SIDEWAYS = 0.5  # outside the screen's sides, faces pointing more than this sideways belong to the side windows
# Above the screen, behind this z, the side windows' tops turn towards the roof (a_pillar.py): there only faces
# between the screen's sides that point less than ROOF_SIDEWAYS sideways are the screen's.
ROOF_Z, ROOF_SIDEWAYS = 0.12, 0.55
# The front side windows' front edges: PILLAR_K y + z = PILLAR_D, the screen's sides' slope seen from the side,
# 0.10 behind the screen's side (z 0.110 at y 0.64), as the side window's edge is at the roof. The body's faces
# facing at least PILLAR_SIDEWAYS sideways and within PILLAR_BAND of it are coloured by it: glass in front of it
# turns paint up to the side windows' top, and paint behind it turns glass only between the mirror's sail and
# the front doors' tops (GLASS_Y), so the sail and the roof rail stay paint.
PILLAR_K = 1.58
PILLAR_D = PILLAR_K * 0.64 + 0.110 - 0.10
PILLAR_SIDEWAYS, PILLAR_TOP, PILLAR_BAND = 0.35, 0.68, 0.15
GLASS_Y = (0.355, 0.645)


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(x, y, z):
    return Vector((x, -z, y))


def zone(c):
    return abs(c.x) < 0.75 and -0.1 < c.z < 1.0 and 0.2 < c.y < 0.72


def pillar_zone(c):
    return 0.45 < abs(c.x) < 0.8 and 0.30 < c.y < PILLAR_TOP and abs(PILLAR_K * c.y + c.z - PILLAR_D) < PILLAR_BAND


def planes():
    """The half-spaces n · p <= d (car coordinates) the screen lies in."""
    up = Vector((0, math.cos(PITCH), -math.sin(PITCH)))
    return [((1, SIDE_K, 0), SIDE_D), ((-1, SIDE_K, 0), SIDE_D), (tuple(up), TOP), (tuple(-up), -BOTTOM)]


def main():
    body = bpy.data.objects['body']
    assert body.matrix_world.is_identity, 'the body keeps the car origin'
    mats = [m.name for m in body.data.materials]
    glass, paint = mats.index('glass'), mats.index('paint')
    bm = bmesh.new()
    bm.from_mesh(body.data)
    hs = [(Vector(n), d) for n, d in planes()]
    for n, d in hs:
        faces = [f for f in bm.faces if zone(to_car(f.calc_center_median())) and f.material_index in (glass, paint)]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * (d / n.length_squared))),
                               plane_no=to_blender(*n))
    changed = 0
    for f in bm.faces:
        c = to_car(f.calc_center_median())
        if f.material_index not in (glass, paint) or not zone(c):
            continue
        between_sides = all(n.dot(c) <= d for n, d in hs[:2])
        sideways = abs(to_car(f.normal).x)
        if c.z < ROOF_Z and (not between_sides or sideways >= ROOF_SIDEWAYS):
            continue
        if not between_sides and sideways > SIDEWAYS:
            continue
        new = glass if between_sides and all(n.dot(c) <= d for n, d in hs[2:]) else paint
        changed += new != f.material_index
        f.material_index = new
    print(f'screen faces recoloured: {changed}')

    pillar = Vector((0, PILLAR_K, 1))
    faces = [f for f in bm.faces if pillar_zone(to_car(f.calc_center_median())) and f.material_index in (glass, paint)]
    geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(pillar * (PILLAR_D / pillar.length_squared))),
                           plane_no=to_blender(*pillar))
    changed = 0
    for f in bm.faces:
        c = to_car(f.calc_center_median())
        if f.material_index not in (glass, paint) or not pillar_zone(c):
            continue
        if all(n.dot(c) <= d for n, d in hs[:2]):
            continue  # the screen's
        if abs(to_car(f.normal).x) < PILLAR_SIDEWAYS:
            continue
        if pillar.dot(c) > PILLAR_D:
            new = paint
        elif GLASS_Y[0] < c.y < GLASS_Y[1]:
            new = glass
        else:
            continue
        changed += new != f.material_index
        f.material_index = new
    print(f'side window faces recoloured: {changed}')
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    bpy.ops.wm.save_mainfile()


main()
