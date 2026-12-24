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

    # Centre sections in mm (rearward, up). Roll out of the wing base,
    # tighten at the lamp tops, then tuck the lower edge back in.
    shoulder = [Vector(p) for p in [(2196,491), (2238,449), (2289,390), (2291,330)]]
    panel = [shoulder[-1], Vector((2292,300)), Vector((2287,186)), Vector((2273,113))]
    skin = set()
    axes = {}

    for side in (1, -1):
        path = [start]
        while True:
            v = path[-1]
            nxt = [e.other_vert(v) for e in v.link_edges if e in border and
                   e.other_vert(v) not in path and side*e.other_vert(v).co.x >= -1e-6]
            if not nxt:
                break
            path.append(nxt[0])
        assert len(path) == 32 and path[14].co.x*side > .6, 'Boot seam sampling changed'

        def patch(a, b, c):
            f = bm.faces.new((a,b,c) if side > 0 else (c,b,a))
            f.smooth = True
            skin.add(f)

        # Merge rows by their projected width so the shelf over each
        # lamp can terminate directly on the existing lens cutout.
        def join(upper, lower):
            i = j = 0
            while i+1 < len(upper) or j+1 < len(lower):
                if j+1 == len(lower) or (i+1 < len(upper) and
                                         abs(upper[i+1].co.x) < abs(lower[j+1].co.x)):
                    patch(upper[i], upper[i+1], lower[j])
                    i += 1
                else:
                    patch(upper[i], lower[j+1], lower[j])
                    j += 1

        prev = path[:9]
        for k, t in enumerate((.05,.2,.46,.60,.84,1.,.026,.092,.17,.21,.29,.41,.56,.67,.75), 9):
            y, z = cubic(*(shoulder if k <= 14 else panel), t)
            if k not in axes:
                axes[k] = bm.verts.new((0,y/1000,z/1000))
            row = [axes[k]]
            edge = path[k if k < 14 else k+4]
            width = abs(edge.co.x)
            sweep = .125 + .038*(1-t) if k <= 14 else .125-.068*t
            correction = edge.co.y - y/1000 + sweep*width**2
            count = 12 if k < 14 else 9
            for j in range(1,count):
                u = j/count
                x = width*u
                row.append(bm.verts.new((side*x, y/1000-sweep*x*x+correction*u**4,
                                         z/1000+(edge.co.z-z/1000)*u*u)))
            row.extend(path[18:13:-1] if k == 14 else [edge])
            join(prev, row)
            prev = row
        join(prev, path[28:][::-1])

    # The reflected horizon follows the analytic section, independent
    # of the spacing of the triangles around the lamp corners.
    for v in {v for f in skin for v in f.verts}:
        x, _, z = v.co
        h = 1000*z
        if h > 330:
            h += (h-330)*.45*x*x
        curve = shoulder if h > 330 else panel
        lo, hi = 0., 1.
        for _ in range(15):
            t = (lo+hi)/2
            if cubic(*curve,t).y > h:
                lo = t
            else:
                hi = t
        a,b,c,d = curve
        tangent = (b-a)*(1-t)**2 + (c-b)*2*t*(1-t) + (d-c)*t*t
        slope = -tangent.x/tangent.y
        sweep = .125+.038*(1-t) if h > 330 else .125-.068*t
        v[shade] = Vector((2*sweep*x,1,slope)).normalized()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
