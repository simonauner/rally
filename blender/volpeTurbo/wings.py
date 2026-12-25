"""Loft the Volpe front pressings between the delivered seams, in millimetres."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

from volpeTurbo.rear import basis


# Forward distance, bonnet seam, root and outside of the shelf (half width, height).
# img-rally2-3, -9 and -10. Pull the shoulder back to the vent and keep
# a broad, nearly level outer rail across the crown of the opening.
SECTIONS = np.array([
    (624, 699, 367, 805, 184, 806, 179),
    (645, 699, 364, 804, 193, 808, 183),
    (662, 699, 361, 802, 202, 821, 189),
    (692, 698, 356, 800, 209, 851, 193),
    (725, 698, 352, 797, 212, 870, 194),
    (770, 699, 349, 791, 214, 877, 196),
    (850, 699, 341, 782, 217, 881, 199),
    (960, 698, 329, 770, 219, 883, 201),
    (1066, 696, 316, 761, 218, 884, 200),
    (1170, 691, 305, 754, 213, 883, 195),
    (1280, 688, 291, 747, 205, 878, 187),
    (1390, 682, 276, 739, 191, 863, 172),
    (1490, 676, 260, 730, 172, 828, 154),
    (1570, 672, 248, 724, 152, 782, 136),
    (1630, 668, 238, 719, 135, 740, 122),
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
    r = min(15, rise*.20, shelf[0]*.36)
    join = 1-r/(rise*1.26)
    for t in np.linspace(0, join, 7)[1:-1]:
        row.append((upper(t), upper(t+.001)-upper(t-.001)))

    # Quadratic fillets tangent to the shelf at both ends. Store their
    # cross derivatives as well, so the highlight stays on the small radius.
    unit = shelf/np.linalg.norm(shelf)
    radius = min(8, shelf[0]*.20)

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
        return d > 785 or z > 12

    # Remove the old slit and repeater before retriangulating the full
    # pressing. Retain the perimeter at the door, arch and folded returns.
    inserts = [v for v in bm.verts if all(f.material_index != paint for f in v.link_faces)]
    bmesh.ops.delete(bm, geom=inserts, context='VERTS')
    def patch():
        return {f for f in bm.faces if not f[lip] and f.material_index == paint
                and all(replace(v) for v in f.verts)}
    bmesh.ops.remove_doubles(bm, verts=list({v for f in patch() for v in f.verts}), dist=.00001)
    skin = patch()
    border = {loop.vert: loop.link_loop_next.vert for f in skin for loop in f.loops
              if sum(g in skin for g in loop.edge.link_faces) == 1}
    boundary = [min(border, key=lambda v: v.co.y)]
    while border[boundary[-1]] != boundary[0]:
        boundary.append(border.pop(boundary[-1]))
    del border[boundary[-1]]
    assert len(border) == 8
    # The other loop belongs to the old opening and goes with the skin.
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
    for d in (654, 662, 670, 681, 692, 704, 718, 734, 750, 770, 790, 805, 840, 880,
              925, 970, 1015, 1066, 1115, 1160,
              1205, 1250, 1295, 1340, 1385, 1430, 1475, 1515, 1550, 1580, 1605, 1628):
        row = profile(d)
        behind, ahead = profile(d-1), profile(d+1)
        current = {}
        for j, (point, across) in enumerate(row):
            if d < 662 and j >= 5:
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
            if j >= 10 and d < 730:
                # The rail curls around the back of the pressing. Blend its
                # tangent into the rear-facing outlet before it reaches the door.
                wall = Vector((side, .84, 0)).normalized()
                normal = normal.slerp(wall, ease((730-d)/46)*ease((j-10)/3))
            normals[v] = normal
        prev = current

    # Rear-facing outlet, narrower at the top. The diagonal wall between
    # the door and the wheel turns the grille towards the back of the car.
    def outlet(inset, depth):
        row = []
        for u, h in ((0, 7), (6, 0), (74, 0), (80, 7), (80, 126), (74, 133), (6, 133), (0, 126)):
            t = (inset+u*(1-inset/40))/80
            z = 36+inset+h*(1-2*inset/133)
            k = (z-36)/133
            x = 807+4*k+t*(56-19*k)-depth*.72
            d = 665-9*k+t*(73-30*k)+depth*.69
            row.append(bm.verts.new((side*x*.001, -d*.001, z*.001)))
        return row[::-1]

    opening = outlet(0, 0)
    first = len(verts)
    verts.extend(opening)
    edges.extend((first+i-1, first+i) for i in range(1, len(opening)))
    edges.append((len(verts)-1, first))
    # Continue the outer wall around the outboard edge of the aperture.
    for d, x in ((744, 870), (763, 875), (786, 878)):
        for z in (60, 113, 162):
            v = bm.verts.new((side*(x-.0006*(z-156)**2)*.001, -d*.001, z*.001))
            verts.append(v)
            normals[v] = Vector((side, .12, -.0012*(156-z))).normalized()

    # In this oblique projection the plateau and the vertical wall are both
    # single-valued. Constrain every longitudinal rail through the fillets.
    uv = [Vector((p.y, p.x-p.z)) for p in map(xyz, verts)]
    out = delaunay_2d_cdt(uv, edges, [list(range(len(boundary)))], 1, 1e-5)
    assert len(out[0]) == len(verts)
    mapped = [verts[ids[0]] for ids in out[3]]
    faces = []
    for tri in out[2]:
        if all(mapped[i] in opening for i in tri):
            continue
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
    for v in opening:
        v[shade] = Vector((side, .84, 0)).normalized()
    if mesh.materials.find('dark') < 0:
        mesh.materials.append(bpy.data.materials['dark'])
    for inset, depth, colour in ((3, 0, 'paint'), (5, 2, 'black'), (7, 12, 'black')):
        inner = outlet(inset, depth)
        for i in range(len(inner)):
            ring = [opening[i-1], opening[i], inner[i], inner[i-1]]
            f = bm.faces.new(ring if side == 1 else ring[::-1])
            f.material_index = mesh.materials.find(colour)
            f[lip] = True
        opening = inner
    backing = bm.faces.new(inner if side == 1 else inner[::-1])
    backing.material_index = mesh.materials.find('dark')
    backing[lip] = True
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts)>3])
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
    pillar_feet()
    wing_details()
    close_bumper_corners()
    sill_join()


def pillar_feet():
    """Blend the cast A-pillars into the wing crown at the mirror triangle."""
    # The roof and wing were cast in different projections. Sample one
    # cubic across both edges, leaving a 4 mm joint in the forward direction.
    def crown(t, inset=0):
        s = 1-t
        x, z = (s**3*np.array([770, 322]) + 3*s*t*(s*np.array([756, 351])
                + t*np.array([740, 356])) + t**3*np.array([709, 364]))
        return x, 622 + (770-x)*.31 - inset, z + inset*.25

    # Below the screen's mid-point both skins have nine stations. Roll
    # their edges into a common recessed gutter behind the mirror.
    def rail(mesh, side, pillar):
        scale = np.array([side, -1, 1])*1000
        lip = mesh.attributes['lip'].data
        folds = {i for f in mesh.polygons if lip[f.index].value for i in f.vertices}
        skin = {i for f in mesh.polygons if not lip[f.index].value for i in f.vertices}
        xyz = np.array([v.co[:] for v in mesh.vertices])*scale

        def stations(ids):
            return sorted((i for i in ids if xyz[i, 0] > 702 and
                           420 < xyz[i, 1] < 555 and 880 < xyz[i, 1:].sum() < 945),
                          key=lambda i: xyz[i, 1])

        edge, back = stations(skin & folds), stations(folds - skin)
        assert len(edge) == len(back) == 9, (mesh.name, xyz[edge], xyz[back])
        for i, j, d in zip(edge, back, (426, 442, 459, 470, 481, 498, 508, 524, 550)):
            u = (d-426)/124
            x = 721 + 39*u + 3*u*(1-u)
            z = 471 - 114*u + 4*u*(1-u)
            mesh.vertices[i].co = (x, d, z + (3 if pillar else -2))/scale
            mesh.vertices[j].co = (x-5, d, z-1)/scale

    # Locate the original seam vertices in mm, independent of vertex order.
    # Run the back of each fold to the same recessed line at the three-way joint.
    corner = (766, 616, 318)
    # The door has one extra vertex between the last rail station and
    # the mirror triangle. Keep its midpoint exact in the mm export.
    bend = (761, 574, 336)
    middle = (np.array((755, 550, 356)) + bend) / 2
    roof = {
        (762, 565, 379): (766, 572, 343),
        (768, 590, 362): (769, 593, 332), (771, 617, 348): crown(0, 4),
        (763, 619, 348): crown(.13, 4), (754, 623, 355): crown(.27, 4),
        (744, 626, 361): crown(.45, 4), (735, 629, 364): crown(.61, 4),
        (726, 632, 361): crown(.78, 4), (707, 638, 366): crown(1, 4),
        (755, 601, 356): (753, 600, 350), (755, 571, 376): (749, 569, 370),
        (735, 611, 369): (735, 609, 363), (725, 621, 367): (725, 621, 365),
        (745, 551, 398): (736, 548, 392),
        (745, 471, 442): (727, 470, 445), (735, 501, 434): (732, 501, 426),
        (764, 563, 376): bend,
        (770, 588, 358): (765, 592, 323), (769, 614, 327): corner,
        (764, 624, 347): (759, 620, 328), (752, 625, 352): (752, 624, 338),
        (743, 628, 358): (744, 626, 345), (736, 629, 359): (735, 629, 351),
    }
    wing = {
        (787, 619, 282): (787, 622, 282), (781, 620, 295): (781, 621, 296),
        (774, 615, 296): (775, 616, 296), (779, 616, 281): (779, 620, 278),
        (769, 623, 321): crown(0), (759, 626, 338): crown(.24),
        (748, 629, 348): crown(.43), (738, 632, 354): crown(.61),
        (728, 635, 358): crown(.78), (709, 641, 363): crown(1),
        (769, 614, 327): corner, (754, 624, 337): (752, 624, 338),
        (744, 626, 346): (744, 626, 345), (734, 629, 352): (735, 629, 351),
    }
    door = {
        (780, 610, 297): (781, 616, 296), (774, 615, 296): (775, 616, 296),
        (772, 602, 316): (771, 615, 320), (770, 589, 322): (770, 592, 328),
        (768, 573, 333): (768, 573, 338),
        (769, 614, 327): corner, (765, 590, 324): (765, 592, 323),
        (764, 574, 334): bend,
        (763, 565, 340): middle, (767, 564, 339): (764, 562, 346),
    }
    for side, suffix in ((1, 'L'), (-1, 'R')):
        for name, points in [('body_roof', roof), ('body_wing_'+suffix, wing),
                             ('body_door_front_'+suffix, door)]:
            mesh = bpy.data.objects[name].data
            scale = np.array([side, -1, 1])*1000
            if points is not wing:
                rail(mesh, side, points is roof)
            found = set()
            for v in mesh.vertices:
                key = tuple(np.rint(v.co[:]*scale))
                if key in points:
                    v.co = points[key]/scale
                    found.add(key)
            assert found == points.keys(), (name, points.keys()-found)
            mesh.update()


def finish_wheel_wells():
    # The floor fan follows the source bumper beyond the actual opening.
    # Pull its tips back inside the rear bumper, behind the mud flaps.
    for vertex in bpy.data.objects['body_floor'].data.vertices:
        x, y, z = vertex.co
        if abs(x) > .76 and 1.68 < y < 1.8 and -.23 < z < -.22:
            vertex.co.y = 1.8 + (y - 1.8) * .2

    black_arch_returns()


def black_arch_returns():
    """The cast turns the sheet 80 mm into each wheel well. Keep the
    shallow seam folds, vent surround and painted outer faces intact."""
    for suffix in ('L', 'R'):
        for panel in ('body_wing_', 'body_door_rear_', 'body_quarter_'):
            mesh = bpy.data.objects[panel+suffix].data
            lip = mesh.attributes['lip'].data
            paint = mesh.materials.find('paint')
            black = mesh.materials.find('black')
            for face in mesh.polygons:
                if face.material_index != paint or not lip[face.index].value:
                    continue
                x, _, z = face.center
                if abs(x) < .7 or z > .15:
                    continue
                widths = [mesh.vertices[i].co.x for i in face.vertices]
                if max(widths) - min(widths) > .06:
                    face.material_index = black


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
    """Fit the amber repeaters to the finished wing skins."""
    from math import cos, sin, pi

    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_wing_'+suffix].data
        if mesh.materials.find('dark') < 0:
            mesh.materials.append(bpy.data.materials['dark'])
        bm = bmesh.new()
        bm.from_mesh(mesh)
        black, amber, dark = (mesh.materials.find(k) for k in ('black', 'amber', 'dark'))

        def vertex(x, y, z):
            return bm.verts.new((side*x/1000, -y/1000, z/1000))

        def face(points, material):
            f = bm.faces.new(points if side == 1 else points[::-1])
            f.material_index = material
            f.smooth = False

        def band(a, b, material):
            for i in range(len(a)):
                face([a[i-1], a[i], b[i], b[i-1]], material)

        # The round repeater sits above the inner roll, on the crown.
        # Sample the pressing so the gasket follows both its rake and taper.
        from mathutils.bvhtree import BVHTree
        tree = BVHTree.FromBMesh(bm)

        def lens_point(u, h, depth):
            d, z = 760+u, 254+h
            hit = tree.ray_cast((side, -d*.001, z*.001), (-side, 0, 0))[0]
            return vertex(side*hit.x*1000+depth, d, z)

        def ring(r, depth):
            return [lens_point(-r*cos(i*pi/10), r*sin(i*pi/10), depth) for i in range(20)]

        base = ring(18, -2)
        seal = ring(18, 3)
        bezel = ring(16, 5)
        glass = ring(15, 11)
        band(base, seal, black)
        band(seal, bezel, dark)
        band(bezel, glass, amber)
        centre = lens_point(0, 0, 14)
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
        rally_sill(sill, side)


def rally_sill(mesh, side):
    """Sweep the rolled shoulder between the original door and floor seams."""
    from math import cos, sin, pi
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    skin = {f for f in bm.faces if not f[lip]}
    border = {l.vert: l.link_loop_next.vert for f in skin for l in f.loops
              if sum(g in skin for g in l.edge.link_faces) == 1}
    verts = [next(iter(border))]
    while border:
        verts.append(border.pop(verts[-1]))
    assert verts.pop() == verts[0]
    bmesh.ops.delete(bm, geom=list(skin), context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
    boundary = list(range(len(verts)))
    # Interpolate the actual shut line, including its rise towards the rear.
    top = sorted((-v.co.y*1000, v.co.z*1000) for v in verts if v.co.z > -.25)
    stations = [-1056, -990, -890, -750, -500, -250, 0, 250, 440, 540, 590, 640, 685, 718]
    widths = [811, 811, 809, 806, 800, 795, 789, 783, 780, 780, 782, 788, 794, 797]

    def height(d):
        return np.interp(d, *zip(*top))

    def width(d):
        return np.interp(d, stations, widths)

    # Fade the shoulder into each wheel return. The folded seams retain
    # their own normals, independent of the visible side of the skirt.
    for v in verts:
        d, z = -v.co.y*1000, v.co.z*1000
        tangent = (width(d+5)-width(d-5))*.1
        fade = min(ease((d+1056)/95), ease((718-d)/105))
        slope = 1.95*fade if z > -250 else -.22
        v[shade] = Vector((side, tangent, slope)).normalized()

    def at(d, z, offset, slope):
        v = bm.verts.new((side*(width(d)+offset)*.001, -d*.001, z*.001))
        tangent = (width(d+5)-width(d-5))*.1
        v[shade] = Vector((side, tangent, slope)).normalized()
        verts.append(v)
        return len(verts)-1

    # img-rally-front-fender-detail-2 and img-rally-side. Two recessed
    # sockets per side. Cut the rolled edge as well as the upright face.
    sockets = [(544, height(544)-29), (-883, height(-883)-29)]
    edges = []
    for drop, offset, slope in ((8, -4, 1.9), (12, -1, .7), (17, 0, .04),
                                (50, -3, -.12), (65, -6, -.35)):
        prev = None
        for d in (-1030, -990, -940, -910, -883, -856, -810, -750, -620, -500,
                  -375, -250, -125, 0, 125, 250, 370, 440, 490, 517, 544, 571, 590, 640, 685, 706):
            if drop < 51 and any(abs(d-c) < 23 for c, _ in sockets):
                prev = None
                continue
            fade = min(ease((d+1056)/95), ease((718-d)/105))
            i = at(d, height(d)-drop, offset*(.45+.55*fade), slope*fade if drop < 17 else -.15)
            if prev is not None:
                edges.append((prev, i))
            prev = i

    rings = []
    for d, z in sockets:
        ring = []
        for i in range(16):
            a = i*pi/8
            dz = 21*sin(a)
            ring.append(at(d+18*cos(a), z+dz, -max(0, dz-12)*.48-max(0, 12-dz)*.09,
                           max(0, dz-12)*.17-.15))
        rings.append(ring)
        edges.extend(zip(ring[-1:]+ring[:-1], ring))

    uv = [Vector((-v.co.y*1000, v.co.z*1000)) for v in verts]
    out = delaunay_2d_cdt(uv, edges, [boundary], 1, 1e-5)
    assert len(out[0]) == len(verts)
    for name in ('dark', 'black'):
        if name not in mesh.materials:
            mesh.materials.append(bpy.data.materials[name])

    def face(ids, material):
        f = bm.faces.new([verts[i] for i in (ids[::-1] if side == 1 else ids)])
        f.material_index = mesh.materials.find(material)
        f.smooth = material == 'paint'
        f[lip] = material != 'paint'

    for tri in out[2]:
        ids = [out[3][i][0] for i in tri]
        if not any(all(i in ring for i in ids) for ring in rings):
            face(ids, 'paint')
    for (d, z), ring in zip(sockets, rings):
        for r, h, depth, mat in [(15, 18, -4, 'paint'), (13, 16, -14, 'dark')]:
            inner = [at(d+r*cos(i*pi/8), z+h*sin(i*pi/8), depth, 0) for i in range(16)]
            for i in range(16):
                face([ring[i-1], ring[i], inner[i]], mat)
                face([ring[i-1], inner[i], inner[i-1]], mat)
            ring = inner
        centre = at(d, z, -15, 0)
        for i in range(16):
            face([ring[i-1], ring[i], centre], 'black')
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
