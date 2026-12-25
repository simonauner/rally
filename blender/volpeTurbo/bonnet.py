"""Fair the bonnet and cut the four louvre beds into the game mesh."""
from math import cos, sin, pi

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

from volpeTurbo.rear import basis


def rebuild_bonnet():
    mesh = bpy.data.objects['body_bonnet'].data
    if mesh.materials.find('dark') < 0:
        mesh.materials.append(bpy.data.materials['dark'])
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    # Discard the old laid-on strips. Keep the connected pressing and its hems.
    todo = [max(bm.verts, key=lambda v: v.co.z)]
    sheet = set(todo)
    while todo:
        v = todo.pop()
        for edge in v.link_edges:
            other = edge.other_vert(v)
            if other not in sheet:
                sheet.add(other)
                todo.append(other)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in sheet], context='VERTS')
    skin = {f for f in bm.faces if not f[lip]}
    edges = [e for e in bm.edges if sum(f in skin for f in e.link_faces) == 1]
    rim = {v for e in edges for v in e.verts}
    verts = sorted({v for f in skin for v in f.verts}, key=lambda v: v.index)
    xyz = np.array([v.co[:] for v in verts])
    # Test containment against the projected top sheet alone. Its rolled
    # underside extends beyond the shut line in a few places.
    ids = {v: i for i, v in enumerate(verts)}
    tree = BVHTree.FromPolygons([(v.co.x, v.co.y, 0) for v in verts],
                                [[ids[v] for v in f.verts] for f in skin], all_triangles=True)

    # Symmetric tensor-product cubic B-spline, regularised across the sparsely
    # sampled corners. Retain the original boundary at the wings and scuttle.
    def design(x, y):
        a = basis((np.atleast_1d(x)+.7)/1.4, 18)
        b = basis((-np.atleast_1d(y)-.68)/1.08, 10)
        return (a[:, :, None]*b[:, None, :]).reshape(len(a), -1)

    mat = design(*xyz[:, :2].T)
    net = np.eye(mat.shape[1]).reshape(21, 13, -1)
    bend = np.vstack([np.diff(net, 2, axis=i).reshape(-1, mat.shape[1]) for i in (0, 1)])
    fit = np.linalg.solve(mat.T @ mat + .003*bend.T @ bend, mat.T @ xyz[:, 2])
    def height(x, y):
        return (design(x, y) @ fit)[0]

    def fair(v):
        x, y, z = v.co
        if v not in rim:
            v.co.z = height(x, y)
        dx = height(x-.001, y)-height(x+.001, y)
        dy = height(x, y-.001)-height(x, y+.001)
        v[shade] = Vector((dx, dy, .002)).normalized()

    # Centre x, fore-aft centre, width, length, spans across, blade count (mm).
    vents = [(0, 1470, 806, 128, 12, 4), (0, 982, 800, 70, 12, 5)]
    vents += [(s*570, 1495, 110, 125, 4, 5) for s in (-1, 1)]
    def inside(x, y, margin=0):
        return any(abs(x*1000-cx) < w/2+margin and abs(-y*1000-cy) < h/2+margin
                   for cx, cy, w, h, _, _ in vents)

    nodes = [v for v in verts if v in rim or not inside(v.co.x, v.co.y, 12)]
    index = {v: i for i, v in enumerate(nodes)}
    constraints = [tuple(index[v] for v in e.verts) for e in edges]
    def point(x, y, dz):
        x, y = x*.001, -y*.001
        return bm.verts.new((x, y, height(x, y)+dz*.001))

    def face(points, material):
        f = bm.faces.new(points)
        f.material_index = mesh.materials.find(material)
        f.smooth = False

    openings = []
    # img-rally-hood-detail, -2 and -3. Leave the dark well visible
    # between painted blades. Carry the livery over the rim and all four bays.
    for cx, cy, w, h, spans, count in vents:
        def loop(inset, dz):
            a, b = w/2-inset, h/2-inset
            r = 12-inset
            row = []
            for j, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                # Reverse below to get CCW winding in Blender XY.
                for k in range(4):
                    angle = (j+k/3)*pi/2
                    row.append(point(cx+sx*(a-r)+r*cos(angle), cy+sy*(b-r)+r*sin(angle), dz))
                if j % 2 == 0:
                    row.extend(point(cx+x, cy+sy*b, dz)
                               for x in np.linspace(sx*(a-r), -sx*(a-r), spans+1)[1:-1])
            return row[::-1]

        outer = loop(0, 0)
        start = len(nodes)
        openings.append(set(outer))
        nodes.extend(outer)
        constraints.extend((start+i, start+(i+1)%len(outer)) for i in range(len(outer)))
        for inset, dz, material in ((2, -2, 'dark'), (4, 1, 'paint'), (7, 1, 'paint'),
                                     (9, -3, 'paint'), (9, -15, 'black')):
            inner = loop(inset, dz)
            for i in range(len(inner)):
                face([outer[i-1], outer[i], inner[i], inner[i-1]], material)
            outer = inner
        # The floor follows the bonnet crown, below the deepest blade.
        centre = point(cx, cy, -16)
        for i in range(len(inner)):
            face([inner[i-1], inner[i], centre], 'black')

        pitch = (h-18)/count
        xs = np.linspace(cx-w/2+9, cx+w/2-9, spans+1)
        # The narrow scuttle slots show a dark throat from ahead.
        profile = ((.06, -10), (.18, -1), (.59, 2), (.70, 1), (.78, -9)) if cy == 982 else (
            (.05, -10), (.18, -4), (.68, 2), (.81, 1), (.89, -9))
        for j in range(count):
            y = cy-h/2+9+j*pitch
            rows = [[point(x, y+t*pitch, dz) for x in xs]
                    for t, dz in profile]
            for k, (back, front) in enumerate(zip(rows, rows[1:])):
                material = ('dark', 'paint', 'paint', 'dark' if cy == 982 else 'paint')[k]
                for i in range(spans):
                    face([front[i], front[i+1], back[i+1], back[i]], material)

        if not cx:
            # Three narrow painted bridges divide each long opening.
            for x in xs[3:-1:3]:
                rows = [[point(x+dx, y, dz) for dx, dz in
                         ((-2, -12), (-2, 3), (2, 3), (2, -12))]
                        for y in (cy-h/2+8, cy+h/2-8)]
                back, front = rows
                for i in range(3):
                    face([front[i], front[i+1], back[i+1], back[i]], 'paint')

    # Triangulate up to the exact perimeter of each opening.
    flat = [v.co.xy.copy() for v in nodes]
    _, _, tris, sources, _, _ = delaunay_2d_cdt(flat, constraints, [], 0, 1e-7)
    assert all(len(s) == 1 for s in sources)
    bmesh.ops.delete(bm, geom=list(skin), context='FACES_ONLY')
    for v in nodes:
        fair(v)
    for tri in tris:
        corners = [nodes[sources[i][0]] for i in tri]
        x, y, _ = sum((v.co for v in corners), Vector())/3
        if any(all(v in hole for v in corners) for hole in openings) or tree.ray_cast((x, y, 1), (0, 0, -1))[0] is None:
            continue
        f = bm.faces.new(corners)
        f.smooth = True
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
