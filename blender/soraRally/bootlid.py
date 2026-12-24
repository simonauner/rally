"""Re-loft the exposed face of the boot lid inside its rolled perimeter."""
import bmesh
import bpy
from mathutils import Vector


def cubic(a, b, c, d, t):
    s = 1 - t
    return a*s**3 + 3*b*s*s*t + 3*c*s*t*t + d*t**3


def rebuild_bootlid():
    mesh = bpy.data.objects['body_bootlid'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']

    # Follow the painted face up to its return, leaving the deck and the
    # separate shelf under the removable wing intact.
    stack = [max(bm.faces, key=lambda f: f.calc_center_median().y if not f[lip] else 0)]
    face = set()
    while stack:
        f = stack.pop()
        if f in face or f[lip]:
            continue
        face.add(f)
        stack.extend(g for e in f.edges for g in e.link_faces)
    border = {e for f in face for e in f.edges if any(g[lip] for g in e.link_faces)}
    rim = {v for e in border for v in e.verts}
    start = max(rim, key=lambda v: v.co.z - abs(v.co.x))
    bmesh.ops.delete(bm, geom=list(face), context='FACES')

    # Two tangent-matched cubic Beziers in side elevation (mm). The first
    # rolls out from under the wing, the second eases down to the bumper.
    crown = [Vector(p) for p in [(2196, 527), (2245, 517), (2258, 491), (2266, 451)]]
    apron = [crown[-1], Vector((2282, 371)), Vector((2302, 230)), Vector((2300, 170))]
    spine = [cubic(*crown, t) for t in (0, .24, .49, .72, .9, 1)]
    spine += [cubic(*apron, t) for t in (.055, .11, .16, .21, .29, .41, .5, .59, .77, .87)]
    centre = [start] + [bm.verts.new((0, y/1000, z/1000)) for y, z in spine[1:]]
    skin = set()

    for side in (1, -1):
        path = [start]
        while True:
            v = path[-1]
            nxt = [e.other_vert(v) for e in v.link_edges if e in border and
                   e.other_vert(v) not in path and side*e.other_vert(v).co.x >= -1e-6]
            if not nxt:
                break
            path.append(nxt[0])
        corner = max(range(len(path)), key=lambda i: side*path[i].co.x)
        top = path[:corner+1]
        rail = path[corner:corner+len(spine)]
        assert len(path) == corner + len(spine) + 7, 'Boot seam sampling changed'

        def patch(*verts):
            f = bm.faces.new(verts if side > 0 else verts[::-1])
            f.smooth = True
            skin.add(f)

        prev = top
        for i, (axis, edge) in enumerate(zip(centre[1:], rail[1:]), 1):
            row = [axis]
            for j, v in enumerate(top[1:-1], 1):
                u = v.co.x / top[-1].co.x
                # Relax the tightly spaced outer samples away from the wing.
                u += (j/corner - u) * min(1, i / 5)
                x = u * edge.co.x
                sweep = .12 + .23*max(0, 1-i/9)**2
                y = axis.co.y - sweep*x*x
                correction = edge.co.y - axis.co.y + sweep*edge.co.x**2
                z = axis.co.z + (edge.co.z-axis.co.z)*u*u
                row.append(bm.verts.new((x, y + correction*u**4, z)))
            row.append(edge)
            for a, b, c, d in zip(prev, prev[1:], row, row[1:]):
                patch(a, b, c)
                patch(c, b, d)
            prev = row

        # Zip the last section to the rounded lower corners.
        low = path[corner+len(spine)-1:][::-1]
        j = k = 0
        while j+k < len(prev)+len(low)-3:
            if abs(prev[j+1].co.x) < abs(low[k+1].co.x):
                patch(prev[j], prev[j+1], low[k])
                j += 1
            else:
                patch(prev[j], low[k+1], low[k])
                k += 1

    # Shade from the continuous profile. Using triangle normals here lets
    # unequal sample spacing along the lamp cuts ripple across the highlight.
    for v in {v for f in skin for v in f.verts}:
        x, _, z = v.co
        height = 1000*(z + .045*x*x)
        curve = crown if height >= crown[-1].y else apron
        lo, hi = 0., 1.
        for _ in range(14):
            t = (lo + hi)/2
            if cubic(*curve, t).y > height:
                lo = t
            else:
                hi = t
        a, b, c, d = curve
        tangent = (b-a)*(1-t)**2 + (c-b)*2*t*(1-t) + (d-c)*t*t
        slope = -tangent.x/tangent.y
        v[shade] = Vector((.26*x + .09*x*slope, 1, slope)).normalized()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
