"""Volpe rear wiper in its parked position, from img-rally-wing and rear-detail."""
import bpy
import numpy as np
from mathutils import Vector

from cast import built, rested, rod, skinned


def fit_rear_wiper():
    hatch = bpy.data.objects['body_tailgate']
    tree = rested([hatch])
    points, sharp = [], []
    groups = {'black': [], 'dark': []}

    def add(vertices, faces, edges, colour):
        start = len(points)
        points.extend(vertices)
        groups[colour].extend(tuple(i+start for i in f) for f in faces)
        sharp.extend((a+start, b+start) for a, b in edges)

    def skin(rings, colour='black'):
        verts, bands, caps = skinned(rings)
        width = len(rings[0])
        add(verts, sum(bands, caps), [(i, i+width) for i in range(len(verts)-width)], colour)

    # Work in mm. Positive x points left as seen from behind. Cast through
    # the finished glass and apron so the blade follows the transverse bow.
    def surface(x, z, material):
        p, n, i, _ = tree.ray_cast(Vector((x*.001, 3, z*.001)), Vector((0, -1, 0)))
        assert p and n.y > 0 and hatch.data.materials[hatch.data.polygons[i].material_index].name == material
        return np.array(p)*1000, np.array(n)

    def blade(x):
        return surface(x, 487+.009*x, 'glass')[0]

    normal = np.array([0., .44, .898])
    across = np.array([0., -.898, .44])

    def section(p, w, h):
        return [p+a*w*across+b*h*normal for a, b in ((-1,-1), (1,-1), (1,1), (-1,1))]

    # Rubber edge and the rolled backing strip.
    xs = np.linspace(-69, 419, 21)
    skin([[blade(x)+a*across+b*normal for a, b in ((-2,-1), (2,-1), (5,8), (-5,8))] for x in xs])
    skin([section(blade(x)+10*normal, 6, 3) for x in xs], 'dark')

    # Two sprung bows with a short central bridge and hook.
    for x in (53, 297):
        skin([section(blade(x+dx)+lift*normal, 4, 2.5) for dx, lift in
              ((-116, 12), (-86, 17), (0, 20), (86, 17), (116, 12))])
    skin([section(blade(x)+lift*normal, 5, 3) for x, lift in
          ((37, 19), (86, 25), (175, 29), (264, 25), (313, 19))])
    skin([section(blade(x)+32*normal, 9, 6) for x in (140, 202)])

    # The spindle is on the painted apron, to the right of the blade.
    base, axis = surface(-225, 426, 'paint')
    for lo, hi, radius, colour in ((-5, 7, 21, 'black'), (6, 25, 12, 'dark'), (24, 31, 10, 'black')):
        add(*rod(base+lo*axis, base+hi*axis, radius, 16), colour)

    heel = base+18*axis
    tip = blade(175)+37*normal
    along = tip-heel
    width = np.cross(normal, along)
    width /= np.linalg.norm(width)
    # Taper the pressed heel into a narrow bar, then turn into the hook.
    rows = []
    for t, lift, w, h in ((0, 0, 11, 8), (.07, 3, 12, 8), (.28, 8, 7, 5),
                           (.66, 11, 5, 3), (.92, 4, 5, 3), (1, 0, 5, 3)):
        centre = heel+t*along+lift*normal
        rows.append([centre+a*w*width+b*h*normal for a, b in ((-1,-1), (1,-1), (1,1), (-1,1))])
    skin(rows)
    vertices = np.array(points)*.001
    centre = (vertices.min(axis=0)+vertices.max(axis=0))/2
    obj = built('rear_wiper', vertices-centre, [(faces, colour, True) for colour, faces in groups.items()],
                sharp, np.ones(len(vertices), bool), False)
    obj.location = centre
    obj['lopsided'] = 1
    obj['joins'] = 0
