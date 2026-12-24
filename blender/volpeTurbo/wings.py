"""Loft the Volpe front pressings between the delivered seams, in millimetres."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

from volpeTurbo.rear import basis


# Forward distance, bonnet seam, root and outside of the shelf (half width, height).
# The ridge in delta_24 arches slightly above the tyre, then runs down to
# the point beside the outer lamp in REC13954-1_56.
SECTIONS = np.array([
    (640, 699, 365, 804, 181, 807, 171),
    (700, 698, 354, 802, 179, 819, 164),
    (770, 699, 349, 797, 182, 846, 169),
    (850, 699, 341, 785, 188, 869, 176),
    (960, 698, 329, 770, 194, 882, 181),
    (1066, 696, 316, 761, 196, 885, 183),
    (1170, 691, 305, 756, 193, 884, 180),
    (1280, 688, 291, 751, 185, 875, 171),
    (1390, 682, 276, 746, 174, 850, 159),
    (1490, 676, 260, 740, 161, 805, 145),
    (1570, 672, 248, 735, 149, 763, 133),
    (1630, 668, 238, 729, 137, 738, 124),
    (1685, 672, 221, 717, 123, 718, 116),
], dtype=float)


def rails(d):
    # Nonuniform cubic Hermite splines, with a shared derivative at each station.
    i = np.searchsorted(SECTIONS[:, 0], d)-1
    a, b, c, e = SECTIONS[i-1:i+3]
    span = c[0]-b[0]
    t = (d-b[0])/span
    m = (c-a)*span/(c[0]-a[0])
    n = (e-b)*span/(e[0]-b[0])
    p = b + t*m + t*t*((3-2*t)*(c-b) + (t-2)*m + (t-1)*n)
    return p[1:].reshape(3, 2)


def ease(t):
    t = np.clip(t, 0, 1)
    return t*t*(3-2*t)


def door_surface(d, z):
    section = basis((np.atleast_1d(z)-160)/160, 4) @ [812, 811, 808, 802, 793, 777, 752]
    return section - .035*(d-500) - .00034*np.maximum(d-745, 0)**2


def section(d):
    top, root, outer = rails(d)
    # A cubic from the bonnet return to the upright part of the wing.
    width, rise = (root-top)*[1, -1]
    a = top + [width*.54, -rise*.12]
    b = root + [-width*.08, rise*.42]
    row = []

    # Bring the door section onto the root before blending it with the
    # bonnet curve. Otherwise the wall can tuck under itself at the join.
    offset = root[0]-door_surface(d, root[1])[0]

    def upper(t):
        s = 1-t
        x, z = s**3*top + 3*s*t*(s*a+t*b) + t**3*root
        x += ease((990-d)/320)*ease(t/.58)*(door_surface(d, z)[0]+offset-x)
        return np.array([x, z])

    # Trim the upper cubic where it meets the inside radius.
    shelf = outer-root
    r = min(23, rise*.23, shelf[0]*.36)
    join = 1-r/(rise*1.26)
    for t in np.linspace(0, join, 7)[1:-1]:
        row.append((upper(t), upper(t+.001)-upper(t-.001)))

    # Quadratic fillets tangent to the shelf at both ends. Store their
    # cross derivatives as well, so the highlight stays on the small radius.
    unit = shelf/np.linalg.norm(shelf)
    radius = min(6, shelf[0]*.20)

    def turn(start, corner, end):
        for t in (0, .28, .58, 1):
            u = (1-t)*start + t*corner
            v = (1-t)*corner + t*end
            row.append(((1-t)*u+t*v, v-u))

    turn(upper(join), root, root+unit*r)
    row.append(((root+outer)*.5, shelf))
    turn(outer-unit*radius, outer, outer+np.array([.055, -1])*radius)
    return row


def loft(mesh, side):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    paint = mesh.materials.find('paint')

    def xyz(v):
        return Vector((side*v.co.x, -v.co.y, v.co.z))*1000

    def replace(v):
        _, d, z = xyz(v)
        return d > 785 or z > 165 or (d > 692 and z > 153)

    # Weld the split ridge inside the patch only. Leave the vent, repeater
    # seat, lower rear corner and all folded returns in the delivered mesh.
    def patch():
        return {f for f in bm.faces if not f[lip] and f.material_index == paint
                and all(replace(v) for v in f.verts)}
    bmesh.ops.remove_doubles(bm, verts=list({v for f in patch() for v in f.verts}), dist=.00001)
    skin = patch()
    border = {loop.vert: loop.link_loop_next.vert for f in skin for loop in f.loops
              if sum(g in skin for g in loop.edge.link_faces) == 1}
    boundary = [min(border, key=lambda v: v.co.y)]
    while border:
        boundary.append(border.pop(boundary[-1]))
    closing = boundary.pop()
    assert closing == boundary[0]
    bmesh.ops.delete(bm, geom=list(skin), context='FACES')
    perimeter = list(map(xyz, boundary))

    def bottom(d):
        cuts = [a.lerp(b, (d-a.y)/(b.y-a.y)) for a, b in zip(perimeter, perimeter[1:]+perimeter[:1])
                if min(a.y, b.y) <= d < max(a.y, b.y)]
        p = min(cuts, key=lambda p: p.z)
        return np.array([p.x, p.z])

    def profile(d):
        row = section(d)
        if d >= 810:
            start = row[-1][0]
            end = bottom(d)
            for t in (.32, .68):
                bulge = min(3, (start[1]-end[1])*.02)
                point = start+t*(end-start)+[4*t*(1-t)*bulge, 0]
                row.append((point, end-start+[4*(1-2*t)*bulge, 0]))
        return row

    verts = boundary.copy()
    normals = {}
    edges = []
    prev = {}
    for d in (705, 726, 736, 747, 756, 766, 776, 784, 795, 805, 840, 880,
              925, 970, 1015, 1066, 1115, 1160,
              1205, 1250, 1295, 1340, 1385, 1430, 1475, 1515, 1550, 1580, 1605, 1628):
        row = profile(d)
        behind, ahead = profile(d-1), profile(d+1)
        current = {}
        for j, (point, across) in enumerate(row):
            if (d < 726 and j >= 5) or (d < 784 and j >= 11):
                continue
            x, z = point
            current[j] = len(verts)
            if j in prev:
                edges.append((prev[j], len(verts)))
            v = bm.verts.new((side*x/1000, -d/1000, z/1000))
            verts.append(v)
            dx, dz = (ahead[j][0]-behind[j][0])/2
            nx, nz = -across[1], across[0]
            normal = Vector((side*nx, dx*nx+dz*nz, nz)).normalized()
            if j <= 5 and d < 1015:
                # Carry the door crown to the inner roll at a common slope
                # across successive rows, even as the fillet radius shrinks.
                crown = Vector((side, -.035, .34+.10*ease((z-210)/100))).normalized()
                fade = ease((1015-d)/285)*ease((305-z)/45)
                normal = normal.slerp(crown, fade)
            normals[v] = normal
        prev = current

    # In this oblique projection the plateau and the vertical wall are both
    # single-valued. Constrain every longitudinal rail through the fillets.
    uv = [Vector((p.y, p.x-p.z)) for p in map(xyz, verts)]
    out = delaunay_2d_cdt(uv, edges, [list(range(len(boundary)))], 1, 1e-5)
    assert len(out[0]) == len(verts)
    mapped = [verts[ids[0]] for ids in out[3]]
    faces = []
    for tri in out[2]:
        f = bm.faces.new([mapped[i] for i in (tri if side == 1 else tri[::-1])])
        f.material_index = paint
        f.smooth = True
        faces.append(f)
    bm.normal_update()
    assert all(f.normal.x*side+f.normal.z > 0 for f in faces)
    # Use only the outside sheet at the boundary, never the wheel return.
    skin = set(faces)
    for v in boundary:
        if not v[shade].length or 710 < xyz(v).y < 780:
            normals[v] = sum((f.normal*f.calc_area() for f in v.link_faces if f in skin),
                             Vector()).normalized()
    for v, normal in normals.items():
        _, d, z = xyz(v)
        # At the lamp the two fillets converge to a single press line.
        # Fade their normals into the side panel as the shelf disappears.
        if d > 1560 and z < 175:
            base = Vector((side, -.43, .14)).normalized()
            normal = base.lerp(normal, ease((1650-d)/90)).normalized()
        v[shade] = normal
    # The cast splits the crease at the vent into several copies. Let all
    # of them meet the same door normal before the ridge disappears.
    for v in bm.verts:
        _, d, z = xyz(v)
        if d >= 920 or not 130 < z < 320:
            continue
        if not any(f.material_index == paint and not f[lip] for f in v.link_faces):
            continue
        base = Vector((side, -.035, .34+.10*ease((z-210)/100))).normalized()
        weight = ease((845-d)/135)*ease((z-130)/22)*ease((320-z)/55)
        n = v[shade] if v[shade].length else v.normal
        # Fade the angle instead of the components of a unit normal.
        v[shade] = n.normalized().slerp(base, weight) if n.length else base
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def rebuild_wings():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_wing_'+suffix].data
        shade = mesh.attributes['shade'].data
        lip = mesh.attributes['lip'].data
        paint = mesh.materials.find('paint')
        skin = {i for f in mesh.polygons if f.material_index == paint and not lip[f.index].value for i in f.vertices}
        folds = {i for f in mesh.polygons if lip[f.index].value for i in f.vertices}
        scale = np.array([side, -1, 1]) * 1000
        x, y, z = (np.array([v.co[:] for v in mesh.vertices])*scale).T
        nx = np.array([s.vector.x for s in shade])
        # The arch lip shares vertices with the face but has its own normals
        # on export. Carry the outward normal down to the opening.
        # Chord length also handles the near-vertical section at the sill.
        arch = sorted((i for i in skin & folds if 718 < y[i] < 1305 and
                       x[i] > 775 and -240 < z[i] < 150 and not nx[i]), key=lambda i: y[i])
        rim = np.column_stack((x, y, z))[arch]
        distance = np.cumsum(np.linalg.norm(np.diff(rim, axis=0), axis=1))
        curve = basis(np.r_[0, distance/distance[-1]], 9)
        smooth = curve @ np.linalg.lstsq(curve, rim, rcond=None)[0]
        for i, delta in zip(arch[1:-1], (smooth-rim)[1:-1]):
            mesh.vertices[i].co += Vector(delta/scale)
            if y[i] <= 790:
                # Sweep the face in towards the sill without rounding the fold.
                u = np.clip((z[i]+240)/240, 0, 1)
                shade[i].vector = Vector((side, .31, .25*u-.22)).normalized()

        door_shoulder(side, suffix)
        loft(mesh, side)
    wing_details()
    close_bumper_corners()
    sill_join()


def door_shoulder(side, suffix):
    """Continue the door crown across the shut line, above the flared arch."""
    for part in ('body_door_front_', 'body_wing_'):
        m = bpy.data.objects[part+suffix].data
        shade = m.attributes['shade'].data
        lip = m.attributes['lip'].data
        paint = m.materials.find('paint')
        skin = {i for f in m.polygons if f.material_index == paint and not lip[f.index].value for i in f.vertices}
        x, y, z = (np.array([v.co[:] for v in m.vertices])*[1000*side, -1000, 1000]).T
        w = ease((y-425)/125)*ease((960-y)/130)*ease((z-171)/26)*ease((320-z)/45)
        width = door_surface(y, z)
        # Soften the reflection at the start of the flare. Its physical
        # radius is narrower than the spacing of the original triangles.
        roll = ease((y-685)/230)*ease((219-z)/49)
        along = -.035 - .00052*np.maximum(y-785, 0) + .06*roll
        up = -.34 - .10*ease((z-210)/100) - .68*roll
        # Continue the door reflection to the root of the ridge. Keep
        # the two normals at its outer edge separate.
        reflection = ease((y-380)/140)*ease((1010-y)/165)*ease((330-z)/60)
        reflection *= ease((z-147-25*ease((y-640)/100))/20)
        for i in skin:
            if not reflection[i] or abs(width[i]-x[i]) > 30:
                continue
            m.vertices[i].co.x += .001*side*w[i]*(width[i]-x[i])
            normal = Vector((side, along[i], -up[i])).normalized()
            n = shade[i].vector
            n[:] = n.lerp(normal, reflection[i]).normalized() if n.length else normal
        m.update()


def wing_details():
    """Fit the inset louvres and amber repeaters to the finished wing skins."""
    from math import atan2, cos, sin, pi

    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_wing_'+suffix].data
        if mesh.materials.find('dark') < 0:
            mesh.materials.append(bpy.data.materials['dark'])
        bm = bmesh.new()
        bm.from_mesh(mesh)
        paint, black, amber, dark = (mesh.materials.find(k) for k in ('paint', 'black', 'amber', 'dark'))
        # Keep the actual cutout in the sheet, replacing its insert and lens.
        rim = []
        inserts = []
        for v in bm.verts:
            mats = {f.material_index for f in v.link_faces}
            if mats == {paint, black}:
                rim.append(v)
            elif mats == {black} or mats == {amber}:
                inserts.append(v)
        bmesh.ops.delete(bm, geom=inserts, context="VERTS")
        assert len(rim) == 8

        def vertex(x, y, z):
            return bm.verts.new((side*x/1000, -y/1000, z/1000))

        def face(points, material):
            f = bm.faces.new(points if side == 1 else points[::-1])
            f.material_index = material
            f.smooth = False

        def band(a, b, material):
            for i in range(len(a)):
                face([a[i-1], a[i], b[i], b[i-1]], material)

        # Follow the tilt of the stamped opening, in millimetres.
        def vent(u, z, depth):
            return vertex(803.5 + .066*(z-40) + .13*u + depth, 683-.07*(z-40)+u, z)

        outline = [(5,43), (-5,43), (-7,46), (-7,149), (-5,152), (5,152), (7,149), (7,46)]
        # Start at the bottom left, looking from outside.
        outer = sorted(rim, key=lambda v: atan2(v.co.z-.0975, v.co.y+.679))
        start = min(range(len(outer)), key=lambda i: (round(outer[i].co.z, 3), outer[i].co.y))
        outer = outer[start:] + outer[:start]
        edge = [vent(u, z, 1) for u, z in outline]
        inner = [vent(u*.82, z, -5) for u, z in outline]
        band(outer, edge, dark)
        band(edge, inner, black)
        face(inner, black)
        for z in range(49, 149, 7):
            a, b = [vent(u, z, -1) for u in (6, -6)]
            face([a, b, vent(-6, z+2, -5), vent(6, z+2, -5)], black)
            face([b, a, vent(6, z-2, -5), vent(-6, z-2, -5)], black)

        # Rounded gasket, bevel and convex lens on the sloping flare.
        def ring(w, h, r, depth):
            points = []
            for j, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                for i in range(4):
                    angle = (j+i/3)*pi/2
                    u = sx*(w-r) + r*cos(angle)
                    z = sz*(h-r) + r*sin(angle)
                    points.append(vertex(842-.435*u+depth, 760-u, 103+z))
            return points

        base = ring(28, 18, 6, -4)
        seal = ring(28, 18, 6, 3)
        bezel = ring(26, 16, 5, 5)
        glass = ring(24, 14, 4, 8)
        band(base, seal, black)
        band(seal, bezel, dark)
        band(bezel, glass, amber)
        centre = vertex(852, 760, 103)
        for i in range(len(glass)):
            face([glass[i-1], glass[i], centre], amber)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()


def close_bumper_corners():
    """Continue the recessed black joint out to the wheel opening."""
    bumper = bpy.data.objects['body_bumper_front'].data
    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_wing_'+suffix].data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        lip = bm.faces.layers.bool['lip']
        black = mesh.materials.find('black')
        # Match the free edge of the wing return to the rim of the bumper.
        def station(v):
            return -v.co.y*1000

        top = sorted((v for v in bm.verts if 1290 < station(v) < 1370
                      and side*v.co.x > .8 and .035 < v.co.z < .048
                      and v.is_boundary and all(f[lip] for f in v.link_faces)), key=station)
        assert len(top) == 7
        rim = [v for v in bumper.vertices if v.co.x*side > .87 and 1310 < station(v) < 1365
               and .024 < v.co.z < .027]
        rim.sort(key=station)
        assert len(rim) == 5

        def seat(x, d, z):
            target = Vector((side*x, -d, z))*.001
            point = min(bumper.vertices, key=lambda v: (v.co-target).length_squared)
            assert (point.co-target).length < .001
            return bm.verts.new(point.co)

        lower = [bm.verts.new(v.co) for v in rim]
        lower.extend((seat(864, 1362, 29), seat(855, 1369, 31)))
        loop = bm.edges.get(top[:2]).link_loops[0]
        reverse = loop.vert == top[0]

        def triangle(a, b, c):
            face = bm.faces.new((c, b, a) if reverse else (a, b, c))
            face.material_index = black
            face[lip] = True

        # Turn back against the end of the bumper's inner black strip.
        inner = seat(856, 1300, 15)
        triangle(seat(856, 1300, 40), top[0], inner)
        triangle(top[0], lower[0], inner)
        for j in range(len(top)-1):
            triangle(top[j], top[j+1], lower[j])
            triangle(top[j+1], lower[j+1], lower[j])
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()


def sill_join():
    """Continue the lower arch into the sill, with a narrow joint under the flare."""
    def ease(t):
        t = np.clip(t, 0, 1)
        return t*t*(3-2*t)

    for side, suffix in ((1, 'L'), (-1, 'R')):
        wing = bpy.data.objects['body_wing_'+suffix].data
        sill = bpy.data.objects['body_sill_'+suffix].data
        for mesh in (wing, sill):
            shade = mesh.attributes['shade'].data
            lip = mesh.attributes['lip'].data
            skin = {i for f in mesh.polygons if not lip[f.index].value for i in f.vertices}
            for v in mesh.vertices:
                x, y, z = (v.co.x*side*1000, -v.co.y*1000, v.co.z*1000)
                if y < 470 or z > -145 or x < 710:
                    continue
                if mesh == wing:
                    # Carry the width of the flare down to the sill instead
                    # of turning it inwards just before the bottom corner.
                    w = ease((y-633)/46)*ease((-z-148)/90)
                    if v.index not in skin and z < -241 and x > 760 and y < 678 and x > 761 + .45*(y-626):
                        # Keep the underside of the door recess behind the sill.
                        v.co.x = side*(.747 + .00078*(y-626))
                        continue
                    if x > 754 and y > 653:
                        v.co.x += side*.014*w
                        if v.index in skin:
                            shade[v.index].vector = Vector((side, .22, -.20)).normalized()
                    continue
                # Tilt the leading edge to follow the tangent of the wheel opening.
                front = ease((y-670)/44)
                v.co.y -= front*(.004 - .002*ease((-z-242)/92))
                v.co.x += side*.016*front*ease((-z-242)/92)
                v.co.z -= .003*ease((y-580)/70)*ease((z+270)/28)
                if z > -250:
                    # Roll the top ledge into the wing instead of letting
                    # the inner edge of the step poke through the paint.
                    v.co.x -= side*.006*ease((y-610)/48)*(1-front)
                elif z > -270:
                    v.co.x += side*.003*ease((y-555)/122)
            mesh.update()
        sill_crease(sill, side)


def sill_crease(mesh, side):
    # The upper step catches the sky. Keep that reflection off the vertical
    # face, even where the step flattens out at the wheel opening.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    top = {f for f in bm.faces if not f[lip] and all(v.co.z > -.27 for v in f.verts)}
    edges = [e for e in bm.edges if any(f in top for f in e.link_faces)
             and any(f not in top for f in e.link_faces)
             and all(v.co.y < -.46 for v in e.verts)]
    bmesh.ops.split_edges(bm, edges=edges)
    for v in bm.verts:
        x, y, z = v.co
        if y > -.54 or z < -.27:
            continue
        if any(f in top for f in v.link_faces):
            v[shade] = Vector((side*.62, .08, .78)).normalized()
        elif any(not f[lip] for f in v.link_faces):
            v[shade] = Vector((side, .16, -.19)).normalized()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
