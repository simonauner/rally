"""Fit blank Swedish registration plates to the existing mounts before baking shadows."""

from math import cos, sin, pi, atan

import bmesh
import bpy
from mathutils import Vector

# One size per car. Narrow rear recesses, or (Sora Turbo) the front intake's centre bay.
SMALL = {'arashiTurbo', 'hoshi4wd', 'nami16', 'soraTurbo'}

# Face centre in car coordinates (height and longitudinal position, mm), dz/dy
# along the face and holder depth. Keep the top clear of hatch lips and grilles.
MOUNTS = {
    'arashiTurbo': ((-57, 1854, 0, 17), (240, -2349, .359, 25)),
    'bayern3': ((-74, 2045, 0, 49), (224, -2271, .10, 14)),
    'brenner5t': ((-68, 2007, 0, 25), (275, -2295, .18, 15)),
    'corbeauGt': ((-75, 1597, 0, 14), (-131, -2018, 0, 13)),
    'corbeauRally': (None, (283, -1976, 0, 44)),
    'henryHatch': ((-181, 2046, 0, 26), (352, -2036, .13, 22)),
    'henryTurbo4x4': ((-177, 1912, 0, 20), (117, -2449, 0, 24)),
    'hoshi4wd': ((-105, 1986, .14, 17), (270, -2225, .158, 28)),
    'kaze18r': ((-7, 1904, 0, 19), (-45, -2494, 0, 17)),
    'kvarn240': ((-94, 2084, 0, 22), (111, -2661, 0, 14)),
    'nami16': (None, (188, -1906, .211, 12)),
    'soraRally': (None, (-39, -2365, 0, 9)),
    'soraTurbo': ((-103, 1958, 0, 15), (-100, -2285, 0, 20)),
    'volpeTurbo': ((-142, 1819, 0, 46), (249, -2037, 0, 32)),
}

# These rear plates belong to the panel itself and dent with it.
EMBEDDED = {'corbeauGt': 'body_bumper_rear', 'corbeauRally': 'body_bootlid', 'soraRally': 'body_bumper_rear'}


def remove_plate(bm, mesh, car):
    """Keep the Corbeau hatch intact: its old face is part of the stamping."""
    if car == 'corbeauRally':
        for f in bm.faces:
            if mesh.materials[f.material_index].name == 'plate':
                f.material_index = mesh.materials.find('black')
        return
    old = {v for f in bm.faces if mesh.materials[f.material_index].name in ('plate', 'yellow_plate') for v in f.verts}
    assert old
    for v in bm.verts:
        x, y, z = v.co * 1000
        if abs(abs(x) - 233) < 6 and abs(z + 39) < 6 and y > 2363:
            old.add(v)
    pending = list(old)
    while pending:
        for edge in pending.pop().link_edges:
            for v in edge.verts:
                if v not in old:
                    old.add(v)
                    pending.append(v)
    bmesh.ops.delete(bm, geom=list(old), context='VERTS')


def fit_plates(car, objects):
    if car not in MOUNTS:
        return
    width = 300 if car in SMALL else 520
    for end, mount in zip((1, -1), MOUNTS[car]):
        if not mount:
            continue
        name = 'plate_front' if end == 1 else EMBEDDED.get(car, 'plate_rear')
        obj = objects[name]
        mesh = obj.data.copy()
        obj.data = mesh
        bm = bmesh.new()
        if name.startswith('body_'):
            bm.from_mesh(mesh)
            remove_plate(bm, mesh, car)
        for mat in ('black', 'plate'):
            if mat not in mesh.materials:
                mesh.materials.append(bpy.data.materials.get(mat) or bpy.data.materials.new(mat))
        black, white = (mesh.materials.find(m) for m in ('black', 'plate'))
        height, z, slope, depth = mount
        angle = atan(slope)
        local = obj.matrix_world.inverted()

        def ring(extra, out):
            points = []
            for corner in range(4):
                sx = 1 if corner in (0, 3) else -1
                sy = 1 if corner < 2 else -1
                for step in range(5):
                    a = (corner + step / 4) * pi / 2
                    x = sx * (width / 2 - 8) + (8 + extra) * cos(a)
                    h = sy * 47 + (8 + extra) * sin(a)
                    y = height + h * cos(angle) - end * out * sin(angle)
                    longitudinal = z + h * sin(angle) + end * out * cos(angle)
                    points.append(bm.verts.new(local @ (Vector((x, -longitudinal, y)) / 1000)))
            return points if end == 1 else points[::-1]

        # Kaze's rounded black holder, raised lip and recessed white face.
        back = ring(5, -depth)
        bm.faces.new(back[::-1]).material_index = black
        for front in (ring(5, 1), ring(4, 2), ring(0, 2), ring(0, 0)):
            for i in range(len(back)):
                bm.faces.new((back[i-1], back[i], front[i], front[i-1])).material_index = black
            back = front
        bm.faces.new(front).material_index = white
        if car in ('brenner5t', 'volpeTurbo'):
            # At these local origins adjacent corner samples round
            # onto one line in mm. Fan both caps from their centres.
            bmesh.ops.poke(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bm.to_mesh(mesh)
        bm.free()
