"""Trim on the finished Henry hatch. Blender axes (left, rear, up), dimensions in mm."""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

from henryHatch.details import edit, weight


def slot(name, colour):
    materials = bpy.data.objects[name].data.materials
    if materials.find(colour) == -1:
        materials.append(bpy.data.materials[colour])
    return materials.find(colour)


def sweep(bm, sections, material, smooth=True):
    """Skin closed cross-sections, keeping the caps sharp even on a rounded bead."""
    rings = [[bm.verts.new(Vector(p)/1000) for p in row] for row in sections]
    faces = []
    for a, b in zip(rings, rings[1:]):
        for i in range(len(a)):
            f = bm.faces.new([a[i-1], a[i], b[i], b[i-1]])
            f.smooth = smooth
            faces.append(f)
    for end in (rings[0], rings[-1]):
        faces.append(bm.faces.new(end))
        for i, v in enumerate(end):
            bm.edges.get((v, end[i-1])).smooth = False
    for f in faces:
        f.material_index = material
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return rings


def turned(bm, start, axis, profile, material, sides=12):
    axis = Vector(axis).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    return sweep(bm, [[Vector(start)+axis*d+r*(u*cos(i*tau/sides)+v*sin(i*tau/sides))
                       for i in range(sides)] for d, r in profile], material)


def cable(bm, points, radius, material):
    points = list(map(Vector, points))
    rings = []
    for i, p in enumerate(points):
        tangent = (points[min(i+1, len(points)-1)]-points[max(i-1, 0)]).normalized()
        u = Vector((0, 1, 0)).cross(tangent).normalized()
        v = tangent.cross(u)
        rings.append([p+radius*(u*cos(j*tau/6)+v*sin(j*tau/6)) for j in range(6)])
    sweep(bm, rings, material)


def ledge(bm):
    # The cast returns end separately inside the hatch. Link the two visible
    # edges directly, from the left end of the plate recess across to the right.
    mesh = bpy.data.objects['body_tailgate'].data
    lips = [f for f in bm.faces if mesh.attributes['lip'].data[f.index].value and
            abs(f.calc_center_median().x) < .44 and .404 < f.calc_center_median().z < .442]
    rim = {v for f in lips for v in f.verts if any(g not in lips for g in v.link_faces)}
    edges = [e for e in bm.edges if all(v in rim for v in e.verts) and any(f in lips for f in e.link_faces)]
    assert len(edges) == 20
    upper = sorted([v for v in rim if v.co.z > .422], key=lambda v: v.co.x)
    lower = sorted(rim-set(upper), key=lambda v: v.co.x)
    assert len(upper) == len(lower) == 11
    # Roll the edge into the crease gradually. The return is deep over the
    # plate and almost flush at the ends. Keep the two rims at separate heights.
    for a, b in zip(upper, lower):
        x = abs(a.co.x)
        fade = weight((x-.22)/.25)
        a.co.y = 2.055-.31*x*x
        a.co.z = .423+.042*x*x
        b.co.y = a.co.y-(.041-.037*fade)
        b.co.z = a.co.z-(.015-.011*fade)
    shade = bm.verts.layers.float_vector['shade']
    for v in bm.verts:
        x, y, z = v.co
        if .429 < z < .565 and abs(x) < .48 and y > 1.97:
            t = weight((.48-abs(x))/.18)*weight((.565-z)/.1)
            v.co.y += t*(2.055-.31*x*x-.38*(z-.423)-y)
            v[shade] = Vector(v[shade]).lerp(Vector((.62*x, 1, .38)).normalized(), t).normalized()
    for i in range(10):
        a, b = upper[i:i+2]
        c, d = lower[i:i+2]
        f = bm.faces.new([a, c, d, b], lips[0])
        f.normal_update()
        if f.normal.z > 0:
            f.normal_flip()
        f.smooth = False
    # Close the triangular ends against the coincident outer corners.
    for i in (0, -1):
        a, b = upper[i], lower[i]
        outer = [max((e.other_vert(v) for e in v.link_edges if e.is_boundary), key=lambda w: abs(w.co.x)) for v in (a, b)]
        assert (outer[0].co-outer[1].co).length < .0001
        face = bm.faces.new([a, b, outer[0]], lips[0])
        face.normal_update()
        if face.normal.z > 0:
            face.normal_flip()
        face.smooth = False
        bmesh.ops.weld_verts(bm, targetmap={outer[1]: outer[0]})
    bmesh.ops.delete(bm, geom=lips, context='FACES')


def plate_reveal(bm):
    # A thin folded surround belongs to the loose plate, with a recessed face.
    dark = slot('plate_rear', 'dark')
    bmesh.ops.delete(bm, geom=list(bm.verts), context='VERTS')
    def corners(w, h, depth):
        return [(sx*x, depth, sz*z) for sx, sz in [(1, 1), (-1, 1), (-1, -1), (1, -1)]
                for x, z in ([(w, h-4), (w-4, h)] if sx == sz else [(w-4, h), (w, h-4)])]
    sweep(bm, [corners(170, 43, -12), corners(170, 43, 13), corners(168, 41, 15),
               corners(164, 38, 15), corners(163, 37, 13)], dark, False)
    face = max((f for f in bm.faces if len(f.verts) == 8), key=lambda f: f.calc_center_median().y)
    face.material_index = slot('plate_rear', 'plate')


def window_header(x):
    """Common contact line under the spoiler, from the centre to each lamp."""
    t = min(abs(x)/493, 1)
    return 1609-78*t*t, 839-14*t*t


LAMP_HEIGHTS = (571, 586, 607, 628, 649, 708, 738, 756, 788, 817, 825)


def rear_lamp_edge(z):
    """Straight in rear elevation, with a continuous depth curve around the pillar."""
    t = (z-571)/254
    return 552-59*t, 1875-344*t+(101+154*t)*t*(1-t)


def rear_window(bm, black):
    """One curved sheet from lamp to lamp. Only the material changes at the frit."""
    import numpy as np
    glass = slot('body_tailgate', 'glass')
    old = [f for f in bm.faces if f.material_index == glass]
    # The cast pane supplies the curvature. Preserve the approved plate stamping.
    sample = sorted({tuple(v.co) for f in old for v in f.verts})
    x, y, z = np.array(sample).T
    t = z-.7
    a, b, c, d, e, g = np.linalg.lstsq(
        np.stack([np.ones_like(t), t, t*t, x*x, t*x*x, x**4], axis=1), y, rcond=None)[0]
    for v in bm.verts:
        x, _, z = v.co*1000
        w = abs(x)
        if z < 435 or z >= 610 or w >= 546:
            continue
        drop = np.interp(w, [0, 94, 198, 311, 377, 405, 445, 487, 546],
                         [28, 26, 24, 24, 28, 30, 23, 14, 0])
        drop *= weight((z-435)/125)
        # Spread the top of the paint pressing to match the lower corners.
        dx = 49*weight((z-460)/115)*weight((540-w)/92)*(w/448)
        v.co.x += (.001 if x > 0 else -.001)*dx
        v.co.y += (.82*drop-.36*dx)/1000
        v.co.z -= drop/1000
    # The lower edge runs just inside the rolled lip.
    lower = [(0, 1973, 543), (52, 1971, 544), (104, 1964, 545), (157, 1956, 547),
             (220, 1944, 549), (283, 1932, 552), (345, 1919, 556), (418, 1899, 559),
             (449, 1886, 561), (520, 1874, 565)]
    # Tuck the frit 2 mm under the gasket to allow for independent rounding
    # of the fixed pane and the removable lamps in the game export.
    side = []
    for z in LAMP_HEIGHTS:
        x, depth = rear_lamp_edge(z)
        side.append((x+2, depth-2, z))
    top = [(x, *window_header(x)) for x in range(460, -1, -46)]
    rim = lower+side+top
    rim += [(-x, y, z) for x, y, z in reversed(rim[1:-1])]
    points = [Vector((x, z)) for x, _, z in rim]
    n = len(points)
    outline = [(i, (i+1) % n) for i in range(n)]
    half = [(0, 598), (24, 597), (57, 592), (93, 584), (116, 579), (135, 577),
            (190, 579), (257, 581), (330, 583), (394, 585), (423, 588),
            (444, 594), (460, 606), (468, 619), (469, 634), (467, 656),
            (458, 686), (449, 718), (440, 750), (431, 771), (421, 786),
            (408, 795), (392, 801), (366, 805), (339, 807), (277, 812), (215, 815),
            (146, 816), (74, 817), (0, 817)]
    inside = half + [(-x, z) for x, z in reversed(half[1:-1])]
    points.extend(map(Vector, inside))
    inner = [(n+i, n+(i+1) % len(inside)) for i in range(len(inside))]
    # Fill the pane inside the moved perimeter, sharing vertices with its ceramic border.
    points.extend(Vector((x, z)) for z in range(610, 790, 32) for x in range(-390, 391, 39))
    coords, _, tris, origins, _, regions = delaunay_2d_cdt(points, outline+inner,
        [list(range(n, n+len(inside)))], 1, .001)
    shade = bm.verts.layers.float_vector['shade']
    verts = []
    for p, source in zip(coords, origins):
        x, z = p/1000
        t = z-.7
        y = a+b*t+c*t*t+(d+e*t)*x*x+g*x**4
        if source and source[0] < n:
            y = rim[source[0]][1]/1000
        v = bm.verts.new((x, y, z))
        v[shade] = Vector((-2*x*(d+e*t+2*g*x*x), 1, -b-2*c*t-e*x*x)).normalized()
        verts.append(v)
    for tri, region in zip(tris, regions):
        f = bm.faces.new([verts[j] for j in reversed(tri)], old[0])
        f.material_index = glass if region else black
        f.smooth = True
    bmesh.ops.delete(bm, geom=old, context='FACES')


def gate_seals(bm, black):
    # The cast already leaves a gap. Put the dark rubber in that gap, with
    # a narrow overlap on the rolled edge. Do not widen the painted panels.
    side = [(609, 1847, 578), (637, 1883, 518), (646, 1897, 494), (655, 1907, 469),
            (663, 1915, 426), (667, 1917, 396), (672, 1918, 349),
            (675, 1917, 319), (679, 1916, 259), (685, 1910, 211),
            (686, 1908, 192), (688, 1906, 181)]
    for sign in (-1, 1):
        sweep(bm, [[(sign*(x+dx), y+dy, z) for dx, dy in
                    [(-2, 1), (3, -1), (1, -8), (-4, -6)]] for x, y, z in side], black)
    bottom = [(0, 2038, 174), (76, 2037, 174), (181, 2030, 175), (296, 2015, 176),
              (363, 2004, 176), (459, 1984, 176), (524, 1967, 176), (587, 1948, 176),
              (670, 1916, 179), (689, 1906, 180)]
    sweep(bm, [[(x, y+dy, z+dz) for dy, dz in [(1, 1), (1, -3), (-7, -4), (-7, 1)]]
               for x, y, z in [(-x, y, z) for x, y, z in reversed(bottom[1:])]+bottom], black)


def tailgate(bm):
    ledge(bm)
    name = 'body_tailgate'
    black = slot(name, 'black')
    metal = slot(name, 'chrome')
    dark = slot(name, 'dark')
    rear_window(bm, black)
    tree = BVHTree.FromBMesh(bm)

    def back(x, z):
        for dz in (0, 1, -1, 2, -2, 4, -4):
            p = tree.ray_cast((x/1000, 2.3, (z+dz)/1000), (0, -1, 0))[0]
            if p:
                return p.y*1000 + dz
        raise ValueError((x, z))

    gate_seals(bm, black)
    stud = (0, back(0, 574), 574)
    axis = (0, 1, 1.17)
    base = turned(bm, stud, axis, [(-6, 19), (7, 19), (10, 17)], black, 24)
    # Radial caps keep the shallow rim triangles valid on the millimetre grid.
    bmesh.ops.poke(bm, faces=[bm.faces.get(base[i]) for i in (0, -1)])
    cap = turned(bm, stud, axis, [(9, 14), (12, 14), (15, 11)], dark, 20)
    bmesh.ops.poke(bm, faces=[bm.faces.get(cap[i]) for i in (0, -1)])
    turned(bm, stud, axis, [(14, 7), (17, 6)], black)
    for side in (-1, 1):
        centre = Vector((side*554, back(side*554, 282), 282))
        axis = Vector((side*.32, 1, -.02)).normalized()
        turned(bm, centre, axis, [(-4, 25), (2, 25)], black, 16)
        turned(bm, centre, axis, [(1, 22), (5, 22), (6, 19)], metal, 16)
        turned(bm, centre, axis, [(5, 13), (8, 13)], dark)
        turned(bm, centre, axis, [(7, 7), (15, 6)], metal, 8)
        cable(bm, [(side*x, back(side*x, z)+out, z) for x, z, out in
                   [(567, 282, 12), (545, 282, 12), (530, 276, 11), (513, 273, 8),
                    (498, 274, 6), (489, 282, 2)]], 1.8, metal)


def lens_seal(bm, name):
    # Each moulded field has its own perimeter. Keep the outside edge seated
    # against the pillar and raise the inside edge slightly above the gasket.
    shade = bm.verts.layers.float_vector['shade']
    border = [e for e in bm.edges if e.is_boundary]
    corners = {v for e in border for v in e.verts}
    # Both lens fields seat on the same line. Snap their common corner to
    # one height before raising the lenses above the black perimeter.
    pivot = bpy.data.objects[name].location*1000
    inner = {}
    for v in corners:
        x, _, z = v.co*1000+pivot
        if abs(abs(x)-rear_lamp_edge(z)[0]) < 8:
            h = min(LAMP_HEIGHTS, key=lambda level: abs(z-level))
            w, depth = rear_lamp_edge(h)
            v.co = (Vector((w if x > 0 else -w, depth, h))-pivot)/1000
            inner[v] = h
    assert sorted(inner.values()) == sorted((*LAMP_HEIGHTS, 649))
    rim = {v: bm.verts.new(v.co.copy()) for v in corners}
    for v in corners:
        n = v[shade].copy().normalized()
        inward = sum((e.other_vert(v).co-v.co for e in v.link_edges if not e.is_boundary), Vector())
        tangent = [e.other_vert(v).co-v.co for e in v.link_edges if e.is_boundary]
        axis = (tangent[0].normalized()-tangent[1].normalized()).normalized()
        across = n.cross(axis).normalized()
        if across.dot(inward) < 0:
            across.negate()
        if inward.length < .0001:
            across = (tangent[0].normalized()+tangent[1].normalized()).normalized()
        v.co += .002*across+.001*n
        if v in inner:
            # Keep the coloured edge parallel to the gasket, including the
            # corners where the normal offset also moves the vertex vertically.
            x, _, z = v.co*1000+pivot
            width = rear_lamp_edge(z)[0]+2
            v.co.x = ((width if x > 0 else -width)-pivot.x)/1000
    for e in border:
        loop = e.link_loops[0]
        a, b = loop.vert, loop.link_loop_next.vert
        f = bm.faces.new([b, a, rim[a], rim[b]])
        f.material_index = 1
        e.smooth = False


def arch_liners(bm):
    # Return the outer edge of each wheelhouse upwards behind the arch lip.
    # This spans the slit between the cast wheelhouse and the turned wheel opening.
    for side in (-1, 1):
        for depth, height in ((1359, -135), (-1257, -128)):
            arc = [v for v in bm.verts if v.co.x*side > .75 and v.co.z > .025 and
                   abs(v.co.y*1000-depth) < 400]
            # Adjacent barrel panels duplicate their end samples. Use one vertex per station.
            arc = sorted({round(v.co.y, 5): v for v in arc}.values(), key=lambda v: v.co.y)
            assert len(arc) > 6
            inside = []
            for v in arc:
                p = v.co*1000
                radial = Vector((0, p.y-depth, p.z-height)).normalized()
                inside.append(bm.verts.new((p + 62*radial - Vector((side*61, 0, 0)))/1000))
            for a, b, c, d in zip(arc, arc[1:], inside[1:], inside):
                f = bm.faces.new([a, b, c, d])
                f.material_index = bpy.data.objects['body_floor'].data.materials.find('black')
                f.normal_update()
                if f.normal.x*side < 0:
                    f.normal_flip()


def components(bm):
    seen = set()
    for v in bm.verts:
        if v in seen:
            continue
        group = {v}
        stack = [v]
        while stack:
            a = stack.pop()
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in group:
                    stack.append(b)
                    group.add(b)
        seen.update(group)
        yield group


def handle(bm, side):
    # Refit the small patch around the grip to the surrounding door surface.
    bar, = [g for g in components(bm) if len(g) == 24]
    bmesh.ops.delete(bm, geom=list(bar), context='VERTS')
    shade = bm.verts.layers.float_vector['shade']
    tree = BVHTree.FromBMesh(bm)

    def uv(v):
        return Vector(((v.co.y*1000-325)/64, (v.co.z*1000-357)/41))

    def panel(y, z):
        return tree.ray_cast((side, y/1000, z/1000), (-side, 0, 0))[0].x*1000*side

    old = {f for v in bm.verts if uv(v).length < 1.65 for f in v.link_faces if not f.material_index}
    border = {e for f in old for e in f.edges if len(set(e.link_faces) & old) == 1}
    boundary = [min((v for e in border for v in e.verts), key=lambda v: v.index)]
    while border:
        e = next(e for e in boundary[-1].link_edges if e in border)
        border.remove(e)
        boundary.append(e.other_vert(boundary[-1]))
    assert boundary.pop() == boundary[0]
    bmesh.ops.delete(bm, geom=list(old), context='FACES')
    verts = list(boundary)
    edges = []
    for r, depth, slope in ((1.15, 0, 0), (1, 1, .32), (.83, 10, .95), (.55, 17, .24), (.25, 18, 0)):
        start = len(verts)
        for i in range(20):
            u, v = cos(tau*i/20), sin(tau*i/20)
            y, z = 325+64*r*u, 357+41*r*v
            p = bm.verts.new(Vector((side*(panel(y,z)-depth), y, z))/1000)
            p[shade] = Vector((side, -.63*slope*u, .37-slope*v)).normalized()
            verts.append(p)
            edges.append((start+i, start+(i+1)%20))
    verts.append(bm.verts.new(Vector((side*(panel(325, 357)-18), 325, 357))/1000))
    verts[-1][shade] = Vector((side, 0, .37)).normalized()
    edges.extend((start+i, len(verts)-1) for i in range(20))
    out = delaunay_2d_cdt(list(map(uv, verts)), edges, [list(range(len(boundary)))], 1, 1e-5)
    assert len(out[0]) == len(verts)
    mapped = [verts[ids[0]] for ids in out[3]]
    for tri in out[2]:
        f = bm.faces.new([mapped[i] for i in (tri if side > 0 else tri[::-1])])
        assert all(e.is_contiguous for e in f.edges if len(e.link_faces) > 1)

    # Narrow bow over the finger pocket and a separate, painted rear cap.
    def grip(sections, material):
        rings = []
        for y, h, out, radius in sections:
            x = panel(y, 357)
            rings.append([(side*(x+out+radius*cos(a)-.36*h*sin(a)), y, 357+h*sin(a))
                          for a in (i*tau/12 for i in range(12))])
        sweep(bm, rings, material)

    grip([(236, 3, 0, 4), (240, 10, 1, 7), (254, 17, 3, 10), (275, 18, 5, 12),
          (298, 13, 12, 12), (325, 11, 15, 11), (352, 12, 12, 12), (378, 17, 6, 12),
          (394, 20, 3, 12)], 0)
    grip([(394, 19, 3, 11), (397, 19, 3, 11)], 1)
    grip([(397, 20, 3, 12), (414, 19, 3, 11), (435, 14, 2, 9), (449, 8, 1, 6),
          (452, 3, 0, 3)], 0)


def wheel_face(bm):
    from math import atan2, hypot
    white, dark, gold, chrome = [slot('wheel', c) for c in ('white', 'dark', 'gold', 'chrome')]
    remove = []
    spokes = []
    for group in components(bm):
        if len(group) == 35:
            spokes.append(group)
        elif len(group) in (12, 24) or (len(group) == 144 and all(abs(v.co.x-.08) < .001 for v in group)):
            remove.extend(group)
    assert len(spokes) == 24 and len(remove) == 216
    bmesh.ops.delete(bm, geom=remove, context='VERTS')
    # Square the slot ends, retaining the shared points on the lip and hub.
    for spoke in spokes:
        for v in spoke:
            x, y, z = v.co*1000
            r = hypot(y, z)
            if 136 < r < 184:
                angle = atan2(z, y)
                centre = round(angle*24/tau)*tau/24
                angle = centre + (angle-centre)*(.82 if x > 60 else .69)
                r = 139 if r < 145 else 181 if r > 175 else r
                v.co = Vector((x, cos(angle)*r, sin(angle)*r))/1000

    # Dish the centre plate down to the four stud seats. Its outer row
    # follows the 48 existing spoke roots, including their angular phase.
    rings = []
    for x, r in [(80, 135), (80, 90), (78, 82), (67, 74), (65, 69), (65, 41), (65, 33)]:
        row = [bm.verts.new(Vector((x, r*cos(i*tau/48), r*sin(i*tau/48)))/1000) for i in range(48)]
        if rings:
            prev = rings[-1]
            for i in range(48):
                f = bm.faces.new([prev[i-1], prev[i], row[i], row[i-1]])
                f.material_index = white
                f.smooth = True
        rings.append(row)
    for row in (rings[1], rings[4]):
        for i, v in enumerate(row):
            bm.edges.get((v, row[i-1])).smooth = False
    axis = (1, 0, 0)
    turned(bm, (0, 0, 0), axis, [(54, 35), (65, 35), (69, 29)], dark, 20)
    turned(bm, (0, 0, 0), axis, [(68, 28), (78, 28), (81, 25)], gold, 20)
    turned(bm, (0, 0, 0), axis, [(80, 22), (82, 22)], dark, 20)
    turned(bm, (0, 0, 0), axis, [(81, 19), (83, 18)], gold, 16)
    for i in range(4):
        a = (i+.5)*tau/4
        pin = (0, 52*cos(a), 52*sin(a))
        turned(bm, pin, axis, [(64, 15), (68, 15), (70, 13)], dark)
        turned(bm, pin, axis, [(69, 11), (82, 11), (84, 9)], chrome, 6)
        turned(bm, pin, axis, [(83, 5), (86, 5)], dark, 8)


def gravel_tread(bm):
    from math import hypot
    # Keep the 325 mm rolling radius and the bead. Sink only the centre belt
    # and build four staggered rows up from it to the old contact surface.
    rubber, black = slot('wheel', 'rubber'), slot('wheel', 'black')
    strips = [v for group in components(bm) if len(group) == 10 for v in group]
    assert len(strips) == 480
    # Retain the fine cuts around the outer sidewall, under the new tread edge.
    bmesh.ops.delete(bm, geom=[v for v in strips if v.co.x < .09], context='VERTS')
    for v in bm.verts:
        x, y, z = v.co
        r = hypot(y, z)
        if r > .32:
            v.co.y *= .318/r
            v.co.z *= .318/r
    for f in bm.faces:
        if all(hypot(v.co.y, v.co.z) > .317 for v in f.verts):
            f.material_index = black

    for j in range(48):
        for lane, (left, right) in enumerate(((-88, -48), (-42, -3), (3, 42), (48, 88))):
            phase = (j+.35*(lane % 2))*tau/48
            def corner(x, along, r):
                a = phase+(along-.25*abs(x))/325
                radius = r - max(0, abs(x)-73)*.29
                return (x, radius*cos(a), radius*sin(a))

            # The outer rows turn down over the shoulder. Leave the buried
            # bottom open, with the belt closing the dark grooves between blocks.
            rows = []
            for x in (left, right):
                rows.append([bm.verts.new(Vector(corner(x, s, r))/1000)
                             for s, r in [(-18, 314), (-16, 325), (16, 325), (18, 314)]])
            a, b = rows
            for verts in ([a[0], a[1], a[2], a[3]], b[::-1],
                          *([a[k], b[k], b[k+1], a[k+1]] for k in range(3))):
                f = bm.faces.new(verts[::-1])
                f.material_index = rubber


def roof_intake(bm):
    # Replace the solid cast scoop with an arched skin over a recessed black duct.
    old, = [g for g in components(bm) if len(g) == 240 and min(v.co.z for v in g) > .85]
    bmesh.ops.delete(bm, geom=list(old), context='VERTS')
    paint, black = slot('body_roof', 'paint'), slot('body_roof', 'black')
    # Distance along roof, half span, crown height, foot height.
    rows = [(-268, 135, 934, 905), (-262, 144, 938, 904), (-243, 152, 942, 902),
            (-211, 159, 947, 896), (-165, 162, 954, 900), (-80, 161, 963, 910),
            (10, 159, 971, 924), (100, 152, 973, 938), (173, 141, 970, 944),
            (208, 122, 964, 947), (224, 96, 959, 948)]
    def arch(y, w, top, foot):
        rise = top-foot
        outer = [(1, 0), (.97, .30), (.91, .68), (.83, .87), (.65, .95), (.35, .99)]
        half = [(w*t, y, foot+rise*h) for t, h in outer]
        crown = half+[(0, y, top)]+[(-x, y, z) for x, _, z in reversed(half)]
        return crown+[(x*.94, y, max(foot, z-6)) for x, _, z in reversed(crown)]

    rings = sweep(bm, [arch(*row) for row in rows], paint)
    for row in rings:
        for i in (0, 12, 13, 25):
            for e in row[i].link_edges:
                if e.other_vert(row[i]) not in row:
                    e.smooth = False
    # Lower sill slopes up from the glass to the duct wall. The front rim
    # stays six mm thick and projects 48 mm ahead of the windscreen seal.
    sweep(bm, [[(-w, y, z), (w, y, z), (w, y, z-5), (-w, y, z-5)]
               for y, w, z in [(-265, 134, 906), (-245, 152, 904), (-210, 156, 903)]], black, False)
    sweep(bm, [[(-148, y, 897), (148, y, 897), (134, y, 937), (0, y, 944), (-134, y, 937)]
               for y in (-212, -207)], black, False)


def high_stop(bm):
    """Underside of the removable spoiler, coordinates relative to its pivot."""
    black, paint, lens = (slot('wing', name) for name in ('black', 'paint', 'tail'))
    # Share the header samples with the detachable spoiler, including both ends.
    pivot = bpy.data.objects['wing'].location*1000
    for v in bm.verts:
        x, _, z = v.co*1000+pivot
        if abs(x) < 510 and z < 834:
            x = max(-493, min(493, round(x/46)*46))
            v.co.x = x/1000
            depth, height = window_header(x)
            v.co.y = (depth-pivot.y)/1000
            v.co.z = (height-pivot.z)/1000
    base = set(bm.verts)
    # A shallow body-colour blister carries the black bezel and the stop lens.
    sweep(bm, [[(x, 0, -44), (x, depth-5, -45), (x, depth, top),
                (x, depth-14, top+15), (x, 4, -26)]
               for x, top, depth in [(-190, -41, 27), (-178, -32, 58), (-165, -22, 86), (-149, -12, 93),
                                     (-130, -9, 94), (130, -9, 94), (149, -12, 93), (165, -22, 86),
                                     (178, -32, 58), (190, -41, 27)]], paint)
    sweep(bm, [[(x, 86, -46), (x, 95, -46), (x, 96, top), (x, 86, top)]
               for x, top in [(-159, -40), (-150, -26), (-136, -16),
                              (136, -16), (150, -26), (159, -40)]], black, False)
    sweep(bm, [[(x, 93, -40), (x, 99, -40), (x, 100, top), (x, 93, top)]
               for x, top in [(-119, -35), (-112, -24), (-106, -22),
                              (106, -22), (112, -24), (119, -35)]], lens, False)
    for v in set(bm.verts)-base:
        v.co.z += .016


def refine():
    edit('body_tailgate', tailgate)
    edit('plate_rear', plate_reveal)
    edit('wing', high_stop)
    for suffix in ('L', 'R'):
        name = 'taillight_'+suffix
        edit(name, lambda bm: lens_seal(bm, name))
    edit('body_floor', arch_liners)
    edit('body_door_L', lambda bm: handle(bm, 1))
    edit('body_door_R', lambda bm: handle(bm, -1))
    edit('wheel', wheel_face)
    edit('wheel', gravel_tread)
    edit('body_roof', roof_intake)
