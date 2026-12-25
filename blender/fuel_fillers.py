"""Fuel doors and exposed caps on the finished body. Dimensions in mm."""
from math import cos, pi, sin

import bmesh
import bpy
from mathutils.bvhtree import BVHTree

# Rearward, height, width, height, corner radius (side projection).
DOORS = {
    'kaze18r': (1710, 254, 151, 148, 25),
    'bayern3': (1815, 173, 153, 139, 22),
    'hoshi4wd': (1650, 324, 173, 137, 26),
    'soraTurbo': (1850, 245, 155, 149, 23),
}


def rectangle(w, h, r):
    # Subdivide the straights too, so the narrow reveal follows the wing.
    for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        x, y = sx*(w/2-r), sy*(h/2-r)
        for j in range(6):
            a = (i+j/5)*pi/2
            yield x+r*cos(a), y+r*sin(a)
        for j in range(1, 5):
            if i % 2:
                yield sx*w/2, y*(1-2*j/5)
            else:
                yield x*(1-2*j/5), sy*h/2


def fit_filler(model):
    side = 1 if model in ('hoshi4wd', 'kaze18r') else -1
    panel = 'body_quarter_L' if side == 1 else 'body_quarter_R'
    mesh = bpy.data.objects['body_shell' if model == 'hoshi4wd' else panel].data
    paint = mesh.materials.find('paint')
    skin = BVHTree.FromPolygons([v.co for v in mesh.vertices],
                                [p.vertices[:] for p in mesh.polygons if p.material_index == paint])
    bm = bmesh.new()
    bm.from_mesh(mesh)

    def point(y, z, depth):
        hit = skin.ray_cast((side, y/1000, z/1000), (-side, 0, 0))[0]
        assert hit is not None and side*hit.x > .5, (model, y, z)
        return bm.verts.new((hit.x + side*depth/1000, y/1000, z/1000))

    def face(loop, material):
        if mesh.materials.find(material) < 0:
            mesh.materials.append(bpy.data.materials[material])
        bm.faces.new(loop[::side]).material_index = mesh.materials.find(material)

    def connect(a, b, material):
        for i in range(len(a)):
            face([a[i-1], a[i], b[i], b[i-1]], material)

    def disc(y, z, sections, count=32, aspect=1):
        # A fan avoids slivers at the edge after millimetre quantisation.
        def close(ring, depth, material):
            centre = point(y, z, depth)
            for i in range(count):
                face([centre, ring[i-1], ring[i]], material)

        previous = None
        for radius, depth, material in sections:
            ring = [point(y+aspect*radius*cos(i*2*pi/count), z+radius*sin(i*2*pi/count), depth)
                    for i in range(count)]
            if previous is None:
                close(ring[::-1], depth, material)
            else:
                connect(previous, ring, material)
            previous = ring
        close(previous, depth, material)

    if model in DOORS:
        # Keep the original painted centre, including the continuous livery.
        y, z, w, h, r = DOORS[model]
        rings = [[point(y+dy, z+dz, depth) for dy, dz in rectangle(w-2*d, h-2*d, r-d)]
                 for d, depth in ((0, -2), (0, 1.6), (3.5, 1.6), (3.5, -2))]
        for i in range(4):
            connect(rings[i-1], rings[i], 'dark')
        if model == 'bayern3':
            # Small finger recess at the trailing edge.
            disc(y+w/2-2, z, [(13, -2, 'dark'), (12, 3, 'dark'), (8, 4, 'black')], 16, .55)
    elif model == 'corbeauGt':
        # The keyed cap overlaps the rear end of the lower C-pillar strip.
        disc(1644, 374, [(40, -2, 'dark'), (39, 9, 'dark'), (35, 12, 'chrome'),
                         (30, 12, 'black'), (26, 15, 'dark'), (10, 16, 'dark'), (8, 17, 'chrome')])
        disc(1644, 374, [(6, 16, 'black'), (6, 19, 'black')], 8, .4)
    elif model == 'volpeTurbo':
        # The rally car has a flush metal filler high on the right pillar.
        disc(1514, 510, [(59, -3, 'dark'), (59, 5, 'dark'), (56, 8, 'chrome'),
                         (39, 8, 'chrome'), (37, 7, 'black'), (34, 8, 'chrome')])
        for i in range(8):
            a = (i+.5)*pi/4
            disc(1514+48*cos(a), 510+48*sin(a), [(3, 6, 'dark'), (3, 10, 'dark')], 8)
        for z in (499, 521):
            disc(1514, z, [(5, 5, 'black'), (5, 11, 'dark')], 12, 2)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
