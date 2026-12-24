"""Parked wipers on the finished screen, including the delivered glass and its moulding."""
import bpy
import numpy as np
from mathutils import Vector

from cast import built, rested, rod, skinned


def parked_wipers(*pairs):
    """For each wiper give the pivot and both blade ends as (x, height) in mm."""
    tree = rested([bpy.data.objects['body_screen']])
    points, faces, sharp = [], [], []

    def surface(xy, height):
        x, y = np.array(xy) / 1000
        at, normal, _, _ = tree.ray_cast(Vector((x, -3, y)), Vector((0, 1, 0)))
        if at is None or normal.y >= 0:
            raise ValueError(f'Wiper off the glass at {xy}')
        return np.array(at) + np.array(normal) * height

    def add(vertices, triangles, edges=()):
        start = len(points)
        faces.extend(tuple(start + i for i in t) for t in triangles)
        sharp.extend((a + start, b + start) for a, b in edges)
        points.extend(vertices)

    for pivot, root, tip in pairs:
        # Sample along the glass. The thin wiping edge touches it, the wider
        # backing strip follows the same curve above it.
        line = np.linspace(root, tip, 11)
        rings = [[surface(q + [0, dy], h) for dy, h in ((-3, -0.001), (3, -0.001),
                                                        (6, 0.011), (-6, 0.011))] for q in line]
        verts, bands, caps = skinned(rings)
        add(verts, sum(bands, caps), [(i, i + 4) for i in range(len(verts) - 4)])
        spindle = surface(pivot, 0.019)
        centre = line[len(line) // 2]
        clip = surface(centre, 0.022)
        add(*rod(surface(pivot, -0.004), spindle, 0.013, 8))
        add(*rod(surface(centre, 0.008), clip, 0.010, 8))
        # The arm bows over the screen, with a wider heel at the spindle.
        knee = surface(np.array(pivot) * 0.55 + centre * 0.45, 0.024)
        add(*rod(spindle, knee, 0.007, 6))
        add(*rod(knee, clip, 0.005, 6))

    vertices = np.array(points)
    centre = (vertices.min(axis=0) + vertices.max(axis=0)) / 2
    obj = built('wipers', vertices - centre, [(faces, 'black', True)], sharp, np.ones(len(points), bool), False)
    obj.location = centre
    obj['lopsided'] = 1
    obj['joins'] = 0
