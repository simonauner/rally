"""Radio aerials on the finished panels. Coordinates in mm, x left and y rearward."""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from cast import skinned


# Panel and centre of the socket in plan view.
MOUNTS = {
    'kvarn240': ('body_deck', 725, 1890),
    'ljung1600': ('body_roof', 0, 1555),
    'corbeauGt': ('body_roof', 0, 96),
    'nami16': ('body_quarter_R', -588, 1420),
    'kaze18r': ('body_quarter_L', 688, 1910),
    'hoshi4wd': ('body_shell', 718, 1705),
    'brenner5t': ('body_quarter_R', -743, 2050),
}


def fit_antennas(model):
    panel, x, y = MOUNTS[model]
    obj = bpy.data.objects[panel]
    surface = BVHTree.FromPolygons(
        [obj.matrix_world @ v.co * 1000 for v in obj.data.vertices],
        [list(f.vertices) for f in obj.data.polygons])
    hit, normal, _, _ = surface.ray_cast((x, y, 1500), (0, 0, -1))
    assert hit and abs(normal.z) > .35, model

    # Separate panels for the low-wing Hoshi and the Corbeau's removable aerial.
    if model in ('hoshi4wd', 'corbeauGt'):
        name = 'body_antenna@road' if model == 'hoshi4wd' else 'body_antenna_no_bar'
        obj = bpy.data.objects.new(name, bpy.data.meshes.new(name))
        bpy.data.collections['Export'].objects.link(obj)

    mesh = obj.data
    local = obj.matrix_world.inverted()
    bm = bmesh.new()
    bm.from_mesh(mesh)

    def turn(profile, material='black', sides=8):
        # Rings of (height, rearward offset, radius). Seat the gasket on
        # the panel tangent, transitioning to a level top on the socket.
        rings = []
        for h, back, radius in profile:
            ring = []
            for j in range(sides):
                dx = radius*cos(tau*j/sides)
                dy = radius*sin(tau*j/sides) + back
                slope = -(normal.x*dx + normal.y*dy)/normal.z
                ring.append((x+dx, y+dy, hit.z+h+slope*max(0, 1-max(0, h-4)/28)))
            rings.append(ring)
        points, bands, caps = skinned(rings)
        slot = mesh.materials.find(material)
        if slot < 0:
            mesh.materials.append(bpy.data.materials[material])
            slot = mesh.materials.find(material)
        verts = [bm.verts.new(local @ (Vector(p)/1000)) for p in points]
        for face in sum(bands, caps):
            bm.faces.new([verts[j] for j in face]).material_index = slot

    if model == 'kvarn240':
        turn([(-5, 0, 18), (6, 0, 17), (30, 6, 8), (38, 8, 6)])
        turn([(35, 7, 4), (849, 199, 2.5)], sides=6)
        turn([(842, 197, 4), (856, 201, 4)], sides=6)
    elif model == 'ljung1600':
        turn([(-5, 0, 20), (6, 0, 19), (24, 12, 12), (66, 65, 6)])
        turn([(63, 61, 4), (255, 321, 2.5)], sides=6)
    elif model == 'corbeauGt':
        turn([(-5, 0, 21), (6, 0, 20), (33, 22, 12), (40, 30, 7)])
        turn([(38, 28, 4), (137, 225, 3), (236, 455, 2.5)], sides=6)
    elif model == 'brenner5t':
        turn([(-6, 0, 18), (6, 0, 18), (34, 3, 12), (49, 5, 13), (87, 9, 7)])
        turn([(84, 9, 4), (500, 53, 2.5)], sides=6)
        # Loading coil and the protective cap on the tip.
        turn([(186+5*j, 20+.53*j, 7 if j % 2 == 0 else 13) for j in range(13)])
        turn([(488, 52, 5), (506, 54, 4)], sides=6)
    elif model == 'nami16':
        turn([(-4, 0, 18), (6, 0, 18), (11, 0, 13)])
        turn([(7, 0, 8), (31, 0, 7), (34, 0, 5)], 'chrome')
    else:
        turn([(-5, 0, 17), (4, 0, 17), (19, 0, 10)])
        turn([(16, 0, 8), (22, 0, 7), (24, 0, 5)], 'chrome')

    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
