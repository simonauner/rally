"""Finish the delivered Corbeau panels in Blender coordinates, in millimetres."""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector


def ease(a, b, x):
    t = min(1., max(0., (x-a)/(b-a)))
    return t*t*(3-2*t)


def round_arch(mesh, side, front):
    """Shape the original pressed skin without moving its seams or wheel opening."""
    # The front three-quarter photo shows a continuous crown above the
    # wheel. At the rear, soften the short vertical stretch above the lip.
    # These are local modelling adjustments, not dimensions of the real car.
    centre, span = (-1062, 330) if front else (1405, 245)
    bands = [(308, 68, 5)] if front else [(269, 32, -4), (337, 75, 3)]
    shade = mesh.attributes['shade'].data
    lip = mesh.attributes['lip'].data
    fixed = {i for face in mesh.polygons if lip[face.index].value for i in face.vertices}
    for v in mesh.vertices:
        x, y, h = v.co*1000
        u = (y-centre)/span
        if v.index in fixed or abs(u) >= 1 or side*x < 750:
            continue
        offset = dy = dh = 0.
        for height, radius, depth in bands:
            t = (h-height)/radius
            if abs(t) >= 1:
                continue
            # A smooth bell in both directions, with zero slope at the
            # boundary. Transport the cast normal by the same deformation.
            a, b = 1-u*u, 1-t*t
            offset += depth*a*a*b*b
            dy -= 4*depth*u*a*b*b/span
            dh -= 4*depth*t*b*a*a/radius
        if offset:
            v.co.x += side*offset/1000
            n = shade[v.index].vector
            shade[v.index].vector = Vector((n.x, n.y-side*n.x*dy, n.z-side*n.x*dh)).normalized()
    mesh.update()


def round_silencer():
    mesh = bpy.data.objects['exhaust'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.normal_update()
    # Remove the box diagonals so the bevel follows the full length of each edge.
    diagonals = [e for e in bm.edges if e.calc_length() > .22 and e.calc_face_angle(1) < .001]
    bmesh.ops.dissolve_edges(bm, edges=diagonals)
    # The casing spans 220 mm along Y. Leave the shorter outlet edges alone.
    corners = [e for e in bm.edges if abs(e.verts[0].co.y-e.verts[1].co.y) > .21
               and abs((e.verts[0].co-e.verts[1].co).normalized().y) > .999]
    assert len(corners) == 4
    bevel = bmesh.ops.bevel(bm, geom=corners, affect='EDGES', offset=.030, segments=5, profile=.5)
    for face in bevel['faces']:
        face.smooth = True
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def refine():
    round_silencer()
    for side, suffix in ((1, 'L'), (-1, 'R')):
        round_arch(bpy.data.objects['body_wing_'+suffix].data, side, True)
        round_arch(bpy.data.objects['body_quarter_'+suffix].data, side, False)
        side_trim(bpy.data.objects['body_door_'+suffix].data, side, True)
        handle(bpy.data.objects['body_door_'+suffix].data, side)
        mirror(bpy.data.objects['mirror_'+suffix].data, side)
        side_trim(bpy.data.objects['body_quarter_'+suffix].data, side, False)
    bumpers()
    tailgate()
    rear_wing()
    optics()
    sills()


def nose():
    mesh = bpy.data.objects['body_bumper_front'].data
    for v in mesh.vertices:
        x, y, h = v.co*1000
        d, w = -y, abs(x)
        # Open the throat ahead of the tyre, turning the leading edge
        # inwards while keeping the rear blade and the arch lip proud.
        duct = ease(1410, 1440, d)*ease(1570, 1470, d)*ease(805, 851, w)
        if duct:
            recess = ease(1420, 1460, d)
            v.co.x += (.006-.033*recess)*duct*(1 if x > 0 else -1)*ease(-235, -160, h)*ease(93, 10, h)
            v.co.y -= .030*duct*ease(1390, 1450, d)*ease(-235, -160, h)*ease(90, 24, h)
            v.co.z += .024*duct*ease(-80, 31, h)*ease(92, 48, h)
        # Carry the crease below the blanking plates out over the splitter.
        lip = ease(1550, 1730, d)*ease(-225, -275, h)
        v.co.y -= lip*(.012*ease(420, 580, w)+.014*ease(-288, -323, h))
    mesh.update()


def towing_eye(name, centre, axis, outward):
    """Folded-back end of the eye goes through the skin into the mount."""
    obj = bpy.data.objects[name]
    mesh = obj.data
    red = bpy.data.materials.get('red') or bpy.data.materials.new('red')
    red.diffuse_color = (.58, .007, .01, 1)
    mesh.materials.append(red)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    axis, outward = Vector(axis), Vector(outward)
    rings = []
    # Flat steel, with a bevel on both sides of the bore and the perimeter.
    for radius, thickness in ((1, 2), (.95, 4), (.71, 4), (.66, 2),
                              (.66, -2), (.71, -4), (.95, -4), (1, -2)):
        ring = []
        for i in range(20):
            t = tau*i/20
            p = Vector(centre) + axis*(29*radius*cos(t)) + outward*(38*radius*sin(t))
            p += axis.cross(outward)*thickness
            ring.append(bm.verts.new(p/1000))
        rings.append(ring)
    for i, ring in enumerate(rings):
        prev = rings[i-1]
        for j in range(len(ring)):
            f = bm.faces.new([prev[j-1], prev[j], ring[j], ring[j-1]])
            f.material_index = len(mesh.materials)-1
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj['lopsided'] = 1  # one towing eye, not a mirrored pair


def bumpers():
    nose()
    towing_eye('body_bumper_front', (-473, -1787, 54), (1, 0, 0), (0, -1, 0))
    rear_apron()
    towing_eye('body_bumper_rear', (-510, 2074, -21), (-.15, 0, .989), (0, 1, 0))


def rear_apron():
    mesh = bpy.data.objects['body_bumper_rear'].data
    for v in mesh.vertices:
        x, y, h = v.co*1000
        # The crease wraps down the corners. Hold the tailgate shut line
        # and bottom seam; round the upper face out above the inset band.
        weight = ease(1710, 1890, y)*ease(166, 87, h)*ease(-174, -115, h)
        turn = ease(485, 900, abs(x))
        groove = ease(-120, -100, h)*ease(-80, -100, h)
        change = weight*(.011*ease(-90, 65, h) - .005*groove)
        v.co.y += change*(1-turn)
        v.co.x += change*turn*(1 if x > 0 else -1)
        # Recess the fog lamp inside its rolled rim.
        r = ((x/97)**2+((h+26)/39)**2)**.5
        v.co.y += .005*ease(1.25, 1, r)*ease(.84, .99, r) - .003*ease(.92, .76, r)
    mesh.update()


def side_trim(mesh, side, door):
    """Press the door moulding and the joint ahead of the rear wheel into the skin."""
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import delaunay_2d_cdt

    # img-side and img-side-2: the rounded end sits just inside the front
    # shut line. Only the upper edge carries on across the quarter panel.
    def height(y):
        return 57 + (y-650)*.061 if door else 73 + (y-650)*.038

    bm = bmesh.new()
    bm.from_mesh(mesh)
    paint = mesh.materials.find('paint')
    dark = mesh.materials.find('dark')
    lip = mesh.attributes['lip'].data
    shade = bm.verts.layers.float_vector['shade']
    patch = []
    for f in bm.faces:
        if f.material_index != paint:
            continue
        if lip[f.index].value:
            # The rear return of the door sits in the shadow of the joint.
            centre = f.calc_center_median()
            if (door and centre.y > .55) or (not door and centre.y < .70 and -.145 < centre.z < .44):
                f.material_index = dark
            continue
        coords = [v.co*1000 for v in f.verts]
        if not door and min(p.y for p in coords) > 1090:
            continue
        distances = [p.z-height(p.y) for p in coords]
        if min(distances) < 52 and max(distances) > -60:
            patch.append(f)

    # Keep the entire perimeter, including the vertices of the rolled edges.
    # Sample the original triangles before replacing the strip between them.
    region = set(patch)
    edges = {e for f in patch for e in f.edges}
    border = [e for e in edges if sum(f in region for f in e.link_faces) == 1]
    verts = sorted({v for e in border for v in e.verts}, key=lambda v: v.index)
    index = {v: i for i, v in enumerate(verts)}
    constraints = [tuple(index[v] for v in e.verts) for e in sorted(border, key=lambda e: e.index)]
    surface = BVHTree.FromPolygons([v.co*1000 for v in bm.verts],
                                   [[v.index for v in f.verts] for f in patch])

    def sample(y, z):
        return surface.ray_cast((side*1100, y, z), (-side, 0, 0))[0]

    # Height relative to the moulding, relief and slope of the relief.
    # The quarter has a narrow recessed seam and a proud lower edge.
    if door:
        profile = [(-36, 0, 0), (-22, 1, .32), (-16, 6, .54), (-5, 9, .06),
                   (8, 8, -.19), (17, 4, -.57), (22, 1, -.28), (32, 0, 0)]
        stations = [(-587, .32), (-581, .72), (-568, .96), (-552, 1)]
        stations += [(y, 1) for y in range(-500, 601, 100)] + [(627, 1), (636, .75)]
    else:
        profile = [(-36, 0, 0), (-12, 3, .04), (-2, 3, -.25),
                   (0, -2, -.55), (4, 0, .35), (14, 0, 0)]
        stations = [(y, 1) for y in (660, 738, 813, 888, 963, 1030)]
        stations += [(1050, .85), (1075, .45)]

    previous = []
    groove = set()
    for y, scale in stations:
        row = []
        for dz, depth, slope in profile:
            z = height(y) + dz*(scale if y < -550 or (y > 1050 and dz < -3) else 1)
            p = sample(y, z)
            assert p is not None, (y, z)
            p.x += side*depth*scale
            v = bm.verts.new(p/1000)
            # Use a common tangent along the crown. Individual cast
            # triangles give noisy slopes under grazing reflections.
            if door:
                dy = .008-.000045*y + ease(-550, -588, y)*depth/34
                dh = .24-.19*ease(-32, 30, dz)
            else:
                dy = .035+.19*ease(870, 1070, y)
                dh = .12-.07*ease(660, 970, y)
                if dz in (-2, 0):
                    groove.add(v)
            v[shade] = Vector((side, -dy+.06*slope*scale, -dh-slope*scale)).normalized()
            row.append(len(verts))
            verts.append(v)
        constraints.extend(zip(row, row[1:]))
        constraints.extend(zip(previous, row))
        previous = row

    if not door:
        # The flush, painted fixing heads visible below the join in
        # img-side.jpg. Embed their bevels directly in the quarter.
        for y in (700, 775, 850, 925, 997):
            z = height(y)-21
            # Return to the panel tangent around each head so highlights
            # cannot fan out along the long triangles between fixings.
            for radius, lift, slope in ((9, 0, 0), (5, 1, .42)):
                ring = []
                for i in range(8):
                    t = i*tau/8
                    p = sample(y+radius*cos(t), z+radius*sin(t))
                    p.x += side*((p.z-z+15)/8+lift)
                    v = bm.verts.new(p/1000)
                    v[shade] = Vector((side, slope*cos(t)-.1, slope*sin(t)-.2)).normalized()
                    ring.append(len(verts))
                    verts.append(v)
                constraints.extend(zip(ring, ring[1:]+ring[:1]))
            p = sample(y, z)
            p.x += side*4
            v = bm.verts.new(p/1000)
            v[shade] = Vector((side, -.1, -.1)).normalized()
            verts.append(v)

    points = [Vector((v.co.y*1000, v.co.z*1000)) for v in verts]
    xy, _, triangles, origins, _, _ = delaunay_2d_cdt(points, constraints, [], 0, .0001)
    assert len(xy) == len(points) and all(len(ids) == 1 for ids in origins)
    bmesh.ops.delete(bm, geom=patch, context='FACES_ONLY')
    for tri in triangles:
        centre = sum((xy[i] for i in tri), Vector((0, 0)))/3
        if sample(*centre) is None:
            continue
        face = bm.faces.new([verts[origins[i][0]] for i in tri[::side]])
        face.material_index = dark if all(v in groove for v in face.verts) else paint
        face.smooth = True
    bmesh.ops.delete(bm, geom=[e for e in edges if not e.link_faces], context='EDGES')
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def handle(mesh, side):
    """Build the painted lift handle, finger cup and separate round insert."""
    from mathutils.geometry import delaunay_2d_cdt

    bm = bmesh.new()
    bm.from_mesh(mesh)
    paint, dark = (mesh.materials.find(name) for name in ('paint', 'dark'))
    shade = bm.verts.layers.float_vector['shade']
    # Remove the delivered rectangular handle and its surround, back to
    # the first uninterrupted ring of door skin. Include room for the plug.
    old = [v for v in bm.verts if 385 < v.co.y*1000 < 580 and 160 < v.co.z*1000 < 280]
    patch = {f for v in old for f in v.link_faces}
    border = [e for e in {e for f in patch for e in f.edges}
              if sum(f in patch for f in e.link_faces) == 1]
    loop = [min((v for e in border for v in e.verts), key=lambda v: v.index)]
    while len(loop) < len(border):
        loop.append(next(e.other_vert(loop[-1]) for e in loop[-1].link_edges
                         if e in border and e.other_vert(loop[-1]) not in loop))
    bmesh.ops.delete(bm, geom=old, context='VERTS')

    def point(y, z, depth):
        # Local quadratic fit to the door above and below the old recess.
        h = z-190
        x = 875 + .025*(y-480) - .00005*(y-480)**2 - .00083*h*h
        return bm.verts.new(Vector((side*(x+depth), y, z))/1000)

    def skin(v):
        _, y, z = v.co*1000
        v[shade] = Vector((side, -.025+.0001*(y-480), .00166*(z-190))).normalized()

    def triangle(a, b, c, material=paint):
        f = bm.faces.new((a, b, c)[::side])
        f.material_index = material
        f.smooth = True

    # img-side, img-side-2 and img-rear-side-2. Sweep a section from
    # the bottom of the cup back under the grip, then over its crown.
    # (height, relief) at midspan, in mm relative to the surrounding skin.
    section = [(-43, 0), (-38, -1), (-31, -8), (-21, -16), (-6, -19),
               (3, -15), (3, 5), (-3, 16), (-2, 21), (3, 23),
               (13, 22), (26, 16), (36, 7), (40, 1), (44, 0)]
    rows = []
    for i in range(13):
        t = tau*i/24
        y = 493-71*cos(t)
        z = 247+.055*(y-493)
        if i in (0, 12):
            row = [point(y, z, 0)]*len(section)
        else:
            row = [point(y, z+sin(t)*h, sin(t)*d) for h, d in section]
            skin(row[0])
            skin(row[-1])
        # Each tip joins the outward skin to the inward return. Let Blender
        # split their normals across the two creases instead of assigning
        # the outward panel normal to the underside as well.
        if rows:
            prev = rows[-1]
            for j in range(len(section)-1):
                mat = dark if 3 <= j <= 6 else paint
                if i < 12:
                    triangle(prev[j], row[j], row[j+1], mat)
                if i > 1:
                    triangle(prev[j], row[j+1], prev[j+1], mat)
        rows.append(row)
    for tip, adjacent in ((rows[0][0], rows[1]), (rows[-1][0], rows[-2])):
        for j in (3, 7):
            bm.edges.get((tip, adjacent[j])).smooth = False
    oval = [r[0] for r in rows] + [r[-1] for r in rows[-2:0:-1]]

    # The round detail below the trailing end is body coloured in both
    # profiles. Only its bevel and narrow reveal are resolved in the photos.
    rings = []
    for radius, depth in ((19, 0), (16, -2), (14, 1), (11, 2)):
        ring = [point(546+radius*cos(i*tau/16), 174+radius*sin(i*tau/16), depth)
                for i in range(16)]
        if rings:
            prev = rings[-1]
            for i in range(16):
                triangle(prev[i-1], prev[i], ring[i])
                triangle(prev[i-1], ring[i], ring[i-1])
        rings.append(ring)
    # Smooth the circular bevel independently of the triangle diagonals.
    for ring, slope in zip(rings, (0, .22, .62, 0)):
        for i, v in enumerate(ring):
            t = i*tau/16
            v[shade] = Vector((side, slope*cos(t)-.018, slope*sin(t)-.027)).normalized()
    centre = point(546, 174, 2)
    skin(centre)
    for i in range(16):
        triangle(ring[i-1], ring[i], centre)

    # Reconnect both openings to the original panel without overlapping it.
    verts = loop + oval + rings[0]
    points = [Vector((v.co.y, v.co.z))*1000 for v in verts]
    cuts = [0, len(loop), len(loop)+len(oval), len(verts)]
    outlines = [list(range(a, b)) for a, b in zip(cuts, cuts[1:])]
    boundary = points[:len(loop)]
    if sum(p.cross(q) for p, q in zip(boundary, boundary[1:]+boundary[:1])) < 0:
        outlines[0].reverse()
    xy, _, triangles, origins, _, regions = delaunay_2d_cdt(points, [], outlines, 0, .0001)
    assert len(xy) == len(points) and all(len(ids) == 1 for ids in origins)
    for tri, region in zip(triangles, regions):
        if region == [0]:
            triangle(*(verts[origins[i][0]] for i in tri))
    assert all(len(e.link_faces) == 2 for v in verts for e in v.link_edges)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def mirror(mesh, side):
    """Round the shell and inset the glass, keeping the delivered foot and pivot."""
    from math import atan2, copysign

    bm = bmesh.new()
    bm.from_mesh(mesh)
    black, dark, glass = (mesh.materials.find(n) for n in ('black', 'dark', 'glass'))
    cap = len(mesh.materials)
    mesh.materials.append(bpy.data.materials['chrome'])
    # The last complete section of the original neck is 43 mm inboard
    # of the local origin. Leave the door end and all its face tags intact.
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if side*v.co.x > -.040], context='VERTS')
    neck = [v for v in bm.verts if v.is_boundary]

    def face(points, material):
        f = bm.faces.new(points)
        f.material_index = material
        f.smooth = True
        return f

    # img-front and img-front-side show a rounded outer cheek and a
    # silver crown. Sections are in the mirror's local frame, from the
    # nose towards the angled glass: depth, centre, half width and height.
    sections = [(-68, 34, 24, 17), (-61, 35, 44, 32),
                (-49, 38, 61, 43), (-32, 41, 72, 50),
                (-10, 44, 79, 55), (12, 46, 82, 57),
                (32, 47, 83, 58), (49, 47, 82, 57),
                (58, 47, 79, 55), (61, 47, 76, 52),
                (61, 47, 72, 48), (56, 47, 70, 46)]
    shell = []
    rings = []
    for k, (depth, centre, width, height) in enumerate(sections):
        ring = []
        for i in range(32):
            t = i*tau/32
            u = copysign(abs(cos(t))**.81, cos(t))
            v = copysign(abs(sin(t))**.81, sin(t))
            x = centre+width*u
            y = depth + (.22+.12*ease(45, -50, depth))*(x-47)
            z = height*v - .038*(x-47) - 2
            ring.append(bm.verts.new(Vector((side*x, y, z))/1000))
        if rings:
            prev = rings[-1]
            for i in range(32):
                # Leave an opening for the neck on the inboard cheek.
                if 6 <= k <= 8 and 14 <= i < 18:
                    continue
                j = (i+1) % 32
                material = black if k >= 9 else dark
                f = face((prev[i], prev[j], ring[j], ring[i]), material)
                if material == dark:
                    shell.append(f)
        rings.append(ring)
    for ring, centre, material in ((rings[0], (side*33, -75, -1), dark),
                                   (rings[-1], (side*47, 56, -2), glass)):
        pole = bm.verts.new(Vector(centre)/1000)
        for i in range(32):
            face((ring[i-1], ring[i], pole), material)

    # Join the two outlines in angular order so the neck and housing
    # form one closed surface even though the sections have different counts.
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    socket = [v for v in bm.verts if v.is_boundary and v not in neck]

    def angles(loop):
        centre = sum((v.co for v in loop), Vector())/len(loop)
        return sorted((atan2(v.co.z-centre.z, v.co.y-centre.y), v) for v in loop)

    a, b = angles(neck), angles(socket)
    i = j = 0
    while i < len(a) or j < len(b):
        p, q = a[i-1][1], b[j-1][1]
        if j == len(b) or (i < len(a) and a[i][0] < b[j][0]):
            face((p, q, a[i][1]), black)
            i += 1
        else:
            face((p, q, b[j][1]), black)
            j += 1
    # The silver top meets the dark shell along one continuous line.
    # Split the shell only, leaving the raised rear rim and glass intact.
    normal = Vector((-.11*side, .02, 1))
    plane = Vector((side*.047, 0, .029))
    geom = shell + list(dict.fromkeys(e for f in shell for e in f.edges))
    geom.extend(dict.fromkeys(v for f in shell for v in f.verts))
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=plane, plane_no=normal, dist=.00001)
    for f in bm.faces:
        centre = f.calc_center_median()
        if f.material_index == dark and centre.x*side > -.040 and (centre-plane).dot(normal) > 0:
            f.material_index = cap
    for e in bm.edges:
        if len({f.material_index for f in e.link_faces}) > 1:
            e.smooth = False
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    assert all(e.is_contiguous for e in bm.edges)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def tailgate():
    """Stamp the plate well and curved pull into the delivered hatch skin."""
    from mathutils.geometry import delaunay_2d_cdt
    from mathutils.bvhtree import BVHTree

    mesh = bpy.data.objects['body_bootlid'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    paint, black, plate = (mesh.materials.find(n) for n in ('paint', 'black', 'plate'))
    shade = bm.verts.layers.float_vector['shade']
    # Drop the old bolt-on bar, stand-off, frame, plate and screws. The
    # delivered brake light housing is a separate component above the glass.
    hardware = [v for v in bm.verts if v.index >= 931 and v.co.z < .45]
    old = [v for v in bm.verts if abs(v.co.x) < .412 and .206 < v.co.z < .442 and v.index < 445]
    patch = {f for v in old for f in v.link_faces}
    assert all(f.material_index == paint and not mesh.attributes['lip'].data[f.index].value for f in patch)
    surface = BVHTree.FromPolygons([v.co*1000 for v in bm.verts], [[v.index for v in f.verts] for f in patch])
    border = [e for e in {e for f in patch for e in f.edges} if sum(f in patch for f in e.link_faces) == 1]
    verts = sorted({v for e in border for v in e.verts}, key=lambda v: v.index)
    index = {v: i for i, v in enumerate(verts)}
    edges = [tuple(index[v] for v in e.verts) for e in sorted(border, key=lambda e: e.index)]
    bmesh.ops.delete(bm, geom=hardware+old, context='VERTS')

    def face(points, material):
        f = bm.faces.new(points)
        f.material_index = material
        f.smooth = True

    # img-rear: the aperture is nearly twice the plate width at the pull.
    # Height, depth on centre, half width of the pressing, centre rise,
    # and blend to the surrounding hatch. All distances in millimetres.
    rows = [(206, 1991, 295, 0, 0), (215, 1982, 302, 0, .1),
            (226, 1956, 310, 0, .55), (235, 1938, 320, 0, .95),
            (239, 1931, 331, 0, 1), (242, 1930, 337, 0, 1),
            (326, 1928, 365, 0, 1), (331, 1929, 368, 0, 1),
            (338, 1935, 371, 0, 1), (343, 1954, 372, 1, 1),
            (346, 1981, 373, 4, 1), (351, 1989, 373, 5, 1),
            (357, 1990, 371, 5, 1), (366, 1985, 365, 6, 1),
            (379, 1973, 346, 7, .85), (390, 1961, 319, 7, .4),
            (401, 1957, 300, 5, 0), (427, 1954, 296, 0, 0)]
    grid = []
    for z, depth, width, rise, blend in rows:
        row = []
        steps = [34, 70, 148, 198, 222, width-60, width-31, width-13, width, width+9, 400]
        for x in [-a for a in reversed(steps)]+[0]+steps:
            t = abs(x)/width
            outer = 1995-.00022*x*x-.135*(z-200)-.0011*max(0, z-340)**2
            y = depth-.00022*x*x
            if blend:
                inside = depth - max(0, depth-1935)*.84*t*t
                y += blend*(inside-y)
            y += ease(width-66, width+7, abs(x))*(outer-y)
            boss = ease(80, 31, abs(x))*ease(354, 382, z)*ease(427, 388, z)
            h = z+rise*(1-min(1, t)**2)+boss*11
            y += 9*boss
            v = bm.verts.new(Vector((x, y, h))/1000)
            row.append(v)
        grid.append(row)

    for i, (lower, upper) in enumerate(zip(grid, grid[1:])):
        for j in range(len(lower)-1):
            # Leave one opening for the plate. The lip of the pull casts
            # a narrow shadow above it, fading out at the rounded ends.
            if i == 5 and 7 <= j < 15:
                continue
            material = black if i == 9 and 5 <= j < 17 else paint
            face((lower[j+1], lower[j], upper[j], upper[j+1]), material)

    # Roll the surround up to a flush plate. Use the same vertices as
    # the well so there is no coplanar backing or intersection.
    rim = grid[5][7:16] + grid[6][7:16][::-1]
    for width, bottom, top, y, material in ((194, 243, 325, 1934, black), (190, 245, 323, 1936, black)):
        ring = []
        for v in rim:
            x = v.co.x*1000
            x = min(width, max(-width, x))
            z = bottom if v.co.z < .28 else top
            ring.append(bm.verts.new(Vector((x, y, z))/1000))
        for i in range(len(rim)):
            face((rim[i], rim[i-1], ring[i-1], ring[i]), material)
        rim = ring
    for i in range(len(rim)//2-1):
        face((rim[i+1], rim[i], rim[-1-i], rim[-2-i]), plate)

    outline = grid[0]+[r[-1] for r in grid[1:-1]]+grid[-1][::-1]+[r[0] for r in grid[-2:0:-1]]
    start = len(verts)
    verts.extend(outline)
    points = [Vector((v.co.x, v.co.z))*1000 for v in verts]
    hole = list(range(start, len(verts)))
    xy, _, triangles, origins, _, regions = delaunay_2d_cdt(points, edges, [hole], 0, .0001)
    assert len(xy) == len(points) and all(len(ids) == 1 for ids in origins)
    for tri, region in zip(triangles, regions):
        if region:
            continue
        x, z = sum((xy[i] for i in tri), Vector((0, 0)))/3
        if surface.ray_cast((x, 2100, z), (0, -1, 0))[0] is not None:
            face([verts[origins[i][0]] for i in reversed(tri)], paint)
    bm.normal_update()
    for row in grid:
        for v in row:
            x, _, z = v.co*1000
            n = v.normal
            if z < 207 or abs(x) > 396 or z >= 425:
                n = Vector((.00044*x, 1, .14+.0019*max(0, z-340))).normalized()
            elif z < 236 and abs(x) < 225:
                n = Vector((.00027*x, 1, {215: 1.65, 226: 2, 235: 1}[round(z)])).normalized()
            v[shade] = n
            assert all(e.is_contiguous for e in v.link_edges)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

    for side, suffix in ((1, 'L'), (-1, 'R')):
        catch(bpy.data.objects['reverse_'+suffix].data, side)


def catch(mesh, side):
    """Retain the reverse lamp centre inside the round rear fastener."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    chrome = len(mesh.materials)
    mesh.materials.append(bpy.data.materials['chrome'])
    # Follow the tilt of the existing disc. Its outer twelve vertices
    # already give the exact position and clocking of the mounting face.
    bmesh.ops.dissolve_faces(bm, faces=[f for f in bm.faces if f.normal.y > .95])
    front = next(f for f in bm.faces if f.normal.y > .95)
    axis = front.normal.normalized()
    centre = front.calc_center_median()
    rim = list(front.verts)
    assert len(rim) == 12
    # Extrude from the original fitting, inheriting its vertex and face data.
    for radius, lift in ((1, 2), (.88, 3), (.72, 0), (.66, -3)):
        ring = [bm.verts.new(centre+(v.co-centre).normalized()*.025*radius+axis*(lift/1000), v)
                for v in rim]
        for i in range(len(rim)):
            f = bm.faces.new((rim[i-1], rim[i], ring[i], ring[i-1]), front)
            f.material_index = chrome
            f.smooth = True
        rim = ring
        centre += axis*(lift/1000)
    bm.faces.new(rim, front).material_index = 0
    bm.faces.remove(front)
    # Short outboard lever, following the mounting plane on each side.
    across = Vector((axis.y, -axis.x, 0)).normalized()*side
    for v in bm.verts:
        d = (v.co-centre)*1000
        if d.dot(across) > 18 and d.dot(axis) > 1:
            lateral = d.dot(across)
            if abs(d.z) < 14:
                v.co += across*((51 if abs(d.z) < 4 else 46)-lateral)/1000
                v.co.z -= .45*d.z/1000
    assert all(e.is_contiguous for e in bm.edges)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def rear_wing():
    """Fair the two blades and the curved uprights without moving the feet."""
    obj = bpy.data.objects['wing']
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for v in bm.verts:
        x, y, z = (v.co+obj.location)*1000
        # The lower blade rises towards the middle in img-rear. Its
        # leading edge stays against the glass at the base of each leg.
        centre = ease(525, 80, abs(x))
        lower = ease(818, 745, z)
        lift = centre*lower*(44+14*ease(1710, 1940, y))
        # Open up the crown of the hoop above the high-level brake light.
        lift += ease(770, 838, z)*ease(605, 185, abs(x))*(16+16*ease(932, 860, z))
        v.co.z += lift/1000
        # Draw the waist of each upright inwards between the two blades.
        waist = ease(595, 721, z)*ease(864, 734, z)*ease(465, 545, abs(x))
        v.co.x -= (1 if x > 0 else -1)*.009*waist
        v.co.y += .017*waist

    # Relax only the cheeks and the ends of the lower blade. Protect the
    # seven vanes across the top and the mounting faces on the glass.
    weights = {}
    for v in bm.verts:
        x, y, z = (v.co+obj.location)*1000
        weights[v] = ease(571, 625, z)*ease(470, 546, abs(x))*ease(941, 855, z)
    for amount in (.32, -.19, .32, -.19):
        offsets = {}
        for v, weight in weights.items():
            if weight:
                delta = sum((e.other_vert(v).co-v.co for e in v.link_edges), Vector())
                offsets[v] = delta*(amount*weight/len(v.link_edges))
        for v, delta in offsets.items():
            v.co += delta
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    high_stop()


def high_stop():
    """Inset the red strip in the hatch lip, behind the wing opening."""
    mesh = bpy.data.objects['body_bootlid'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    black, paint = (mesh.materials.find(n) for n in ('black', 'paint'))
    tail = len(mesh.materials)
    mesh.materials.append(bpy.data.materials['tail'])
    # Remove just the simple black housing supplied with the hatch.
    housing = [v for v in bm.verts if abs(abs(v.co.x)-.135) < .0001
               and .794 < v.co.z < .837 and 1.449 < v.co.y < 1.498
               and all(f.material_index == black for f in v.link_faces)]
    assert len(housing) == 8
    template = next(iter(housing[0].link_faces))
    rings = []
    for y, radius, material in ((1494.5, 18, black), (1504, 21, paint),
                                (1509, 18, paint), (1509, 15, black),
                                (1507, 13, black), (1509, 11, tail)):
        ring = []
        for side in (1, -1):
            for i in range(9):
                t = (i-4)*tau/16
                x = side*(117+radius*cos(t))
                z = 840+side*radius*sin(t)
                ring.append(bm.verts.new(Vector((x, y, z))/1000, housing[0]))
        if rings:
            prev = rings[-1]
            for i in range(len(ring)):
                f = bm.faces.new((ring[i-1], ring[i], prev[i], prev[i-1]), template)
                f.material_index = material
                f.smooth = True
        rings.append(ring)
    bm.faces.new(rings[0], template).material_index = black
    bm.faces.new(rings[-1][::-1], template).material_index = tail
    bmesh.ops.delete(bm, geom=housing, context='VERTS')
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def optics():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        headlamp(bpy.data.objects['headlight_'+suffix].data, side)
        rear_lamp(bpy.data.objects['taillight_'+suffix].data)


def headlamp(mesh, side):
    """Press the two fluted reflectors behind the delivered clear cover."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    lamp, chrome = (mesh.materials.find(n) for n in ('lamp', 'chrome'))
    axis = Vector((.15*side, -1, .30)).normalized()
    # The delivered lamps share the same ring order. Each reflector is
    # tilted differently. Work from the centre of each actual section.
    for start, count, depth in ((107, 24, 9), (372, 32, 12)):
        steps = 7 if count == 24 else 8
        outer = start+(steps-1)*count
        assert all(any(f.material_index == chrome for f in bm.verts[i].link_faces)
                   for i in range(outer, outer+count))
        for row in range(steps):
            i = start+row*count
            loop = bm.verts[i:i+count]
            centre = sum((v.co for v in loop), Vector())/count
            t = row/(steps-1)
            for k, v in enumerate(loop):
                d = v.co-centre
                # Broaden the mouths into the surround. Square off the
                # lower corners, following the lower edge of the lens.
                u, h = side*d.x*1000, d.z*1000
                corner = (u*h/1250)**2
                gain = .055+.06*corner
                if count == 24:
                    gain = (gain+.14*ease(0, -36, u))*ease(32, 10, h)
                else:
                    gain *= ease(5, -12, h)*ease(10, -20, u)
                v.co += d*gain*t
                # Alternating facets pick up light from different parts
                # of the bowl. Keep a smooth rolled lip around the opening.
                flute = (1 if k % 2 else -1)*2.5 if row < steps-3 else 0
                v.co += axis*(flute-depth*(1-t)**2)/1000
            for v in loop:
                for e in v.link_edges:
                    w = e.other_vert(v)
                    if abs(w.index-v.index) == count and start <= w.index < outer:
                        e.smooth = False
        # Polish the rolled edge. Leave the entire bowl emissive.
        for f in bm.faces:
            ids = [v.index for v in f.verts]
            if min(ids) < start or max(ids) >= outer+count:
                continue
            if mesh.materials[f.material_index].name == 'black':
                f.material_index = chrome

    # Carry the bulb shields with the deeper seats, retaining the original
    # electrical centres and the small inboard clear insert.
    for first, last, depth in ((96, 107, 9), (785, 859, 9), (275, 372, 12)):
        for v in bm.verts[first:last]:
            v.co -= axis*depth/1000
    # Export splits smooth faces on sharp edges. Preserve the two
    # triangles of each facet together, creasing the steps between bands.
    for e in bm.edges:
        i, j = sorted(v.index for v in e.verts)
        if ((107 <= i < j < 203 and (i-107)//24 == (j-107)//24)
                or (372 <= i < j < 532 and (i-372)//32 == (j-372)//32)
                or (859 <= i < j < 979 and j-i == 16)
                or (628 <= i < 679 and j >= 1012)):
            e.smooth = False
    # Cut the facets back behind the rim to form the two returns at
    # the pointed inner end and behind the outer reflector.
    for v in bm.verts[1012:1030]:
        v.co -= axis*.005
    for v in bm.verts[628:679]:
        v.co -= axis*(.003 if v.index % 2 else .001)
    for f in bm.faces:
        ids = [v.index for v in f.verts]
        if (275 <= min(ids) and max(ids) < 292) or (834 <= min(ids) and max(ids) < 859):
            f.material_index = chrome
        if 891 <= min(ids) and max(ids) < 923:
            f.material_index = chrome
    # Fluted inner insert. The existing rings follow the rake of the lens.
    for v in bm.verts[923:955]:
        v.co += axis*(.0017 if v.index % 2 else -.0017)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def rear_lamp(mesh):
    """Continue the red outer lens over both fields of the 206 lamp."""
    v = mesh.vertices
    shade = mesh.attributes['shade'].data
    # Straighten the folded return behind the top inboard corner.
    # The first 49 vertices seat the lens against the hatch and quarter.
    for i in range(54, 58):
        v[i].co = v[53].co.lerp(v[58].co, (i-53)/5)

    # Each field has three bevel loops of 25 bottom/top pairs around
    # nineteen columns. Bring the recessed optics up to the rolled edge.
    # Fade out the relief at the tips where the bevels narrow to
    # a millimetre. Keep the rings separate after export rounding.
    def relief(col):
        return ease(1, 5, min(col, 24-col))

    for start, rows in ((98, 8), (400, 11)):
        # Narrow the join without changing the boundary of the housing.
        lower = start == 98
        for ring, shift in enumerate((.001, .002, .0025)):
            first = start+50*ring+int(lower)
            for i in range(first, first+50, 2):
                v[i].co.z += relief((i-first)//2)*(shift if lower else -shift)
        for i in range(start+100, start+150):
            n = shade[i].vector.copy()
            n.z = 0
            v[i].co += n.normalized()*(.0023*relief((i-start-100)//2))
        for col in range(19):
            bottom = start+100+2*(col+3)
            top = bottom+1
            for row in range(rows):
                i = start+150+col*rows+row
                t = (v[i].co.z-v[bottom].co.z)/(v[top].co.z-v[bottom].co.z)
                n = shade[bottom].vector.lerp(shade[top].vector, t)
                outward = Vector((n.x, n.y, 0)).normalized()
                # Shallow convex cover with fine horizontal fluting.
                v[i].co += outward*relief(col+3)*(.0023+.008*t*(1-t))
                n.z += .045 if row % 2 else -.045
                shade[i].vector = n.normalized()

    # Give the inner bevel clearance from the two tight bends at the hatch.
    for i, towards in ((500, 550), (503, 555)):
        v[i].co = v[i].co.lerp(v[towards].co, .12)
    mesh.update()


def sills():
    """Rounded lower return and three recessed openings in each skirt."""
    # Match the slight rise under the door on both the skirt return
    # and the narrow strip closing it against the underside.
    def rise(y, height=.012, start=-.54):
        return height*ease(start, .12, y)*ease(.54, .12, y)

    floor = bpy.data.objects['body_floor'].data
    for v in floor.vertices:
        if abs(v.co.x) > .76 and abs(v.co.z+.268) < .0001:
            # Allow for the wider spacing of the floor vertices.
            v.co.z += rise(v.co.y, .014, -.50)
    floor.update()

    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_sill_'+suffix].data
        shade = mesh.attributes['shade'].data
        # The delivered sill has six rows between the door and floor.
        # Bring the crown higher through the middle and roll the underside
        # in sooner, leaving both end joints fixed.
        for row, dx, dz, slope in ((1, 2, 1, .29), (2, 5, 6, .18),
                                   (3, 4, 10, -.18), (4, -2, 12, -.62)):
            for v in mesh.vertices[13*row+1:13*row+12]:
                y = v.co.y*1000
                t = ease(-554, -240, y)*ease(547, 170, y)
                v.co += Vector((side*dx, 0, dz))*t/1000
                n = shade[v.index].vector
                target = Vector((side, n.y, slope)).normalized()
                shade[v.index].vector = n.lerp(target, t).normalized()
        for v in mesh.vertices:
            if v.co.z < -.265:
                v.co.z += rise(v.co.y)
        mesh.update()

        # img-side and img-side-2. The end openings sit beyond the
        # vertical joints, on the continuations of the sill under the arches.
        for panel, y, z in (('wing', -597, -222), ('sill', 45, -222),
                             ('quarter', 710, -215)):
            skirt_opening(bpy.data.objects['body_'+panel+'_'+suffix].data, side, y, z)


def skirt_opening(mesh, side, y, z):
    """Inset a dark socket with a rolled painted edge into the existing skin."""
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import closest_point_on_tri, delaunay_2d_cdt

    if mesh.materials.find('dark') < 0:
        mesh.materials.append(bpy.data.materials['dark'])
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lip = mesh.attributes['lip'].data
    centre = Vector((0, y, z))

    def project(v):
        return Vector((0, v.co.y, v.co.z))*1000

    patch = {f for f in bm.faces if not lip[f.index].value and
             f.material_index == mesh.materials.find('paint') and
             (closest_point_on_tri(centre, *map(project, f.verts))-centre).length < 22}
    surface = BVHTree.FromPolygons([v.co*1000 for v in bm.verts],
                                   [[v.index for v in f.verts] for f in patch])
    edges = {e for f in patch for e in f.edges}
    border = [e for e in edges if sum(f in patch for f in e.link_faces) == 1]
    verts = sorted({v for e in border for v in e.verts}, key=lambda v: v.index)
    index = {v: i for i, v in enumerate(verts)}
    constraints = [tuple(index[v] for v in e.verts) for e in sorted(border, key=lambda e: e.index)]

    def sample(u, h):
        return surface.ray_cast((side*1100, u, h), (-side, 0, 0))[0]

    dark = set()
    for radius, depth in ((18, 0), (14, 0), (12, -1), (10, -2)):
        ring = []
        for i in range(16):
            a = tau*i/16
            p = sample(y+radius*cos(a), z+radius*sin(a))
            p.x += side*depth
            v = bm.verts.new(p/1000)
            if depth < 0:
                dark.add(v)
            else:
                v[shade] = Vector((side, -.05*cos(a), -.05*sin(a))).normalized()
            ring.append(len(verts))
            verts.append(v)
        constraints.extend(zip(ring, ring[1:]+ring[:1]))

    points = [project(v).yz for v in verts]
    xy, _, triangles, origins, _, _ = delaunay_2d_cdt(points, constraints, [], 0, .0001)
    assert len(xy) == len(points) and all(len(ids) == 1 for ids in origins)
    bmesh.ops.delete(bm, geom=list(patch), context='FACES_ONLY')
    for tri in triangles:
        mid = sum((xy[i] for i in tri), Vector((0, 0)))/3
        if sample(*mid) is None:
            continue
        face = bm.faces.new([verts[origins[i][0]] for i in tri[::side]])
        material = 'dark' if all(v in dark for v in face.verts) else 'paint'
        face.material_index = mesh.materials.find(material)
        face.smooth = True
    bmesh.ops.delete(bm, geom=[e for e in edges if not e.link_faces], context='EDGES')
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def fit_pillar_feet():
    """Keep the black scuttle inside the painted A-posts, as in img-front-side.jpg."""
    cowl = bpy.data.objects['body_cowl'].data
    roof = bpy.data.objects['body_roof'].data.vertices
    bonnet = bpy.data.objects['body_bonnet'].data.vertices
    for side, suffix, start in ((1, 'L', 18), (-1, 'R', 59)):
        # Follow the stamped windscreen corner down to the bonnet return.
        for i, point in enumerate((roof[55], roof[54], roof[53], bonnet[252])):
            x, y, z = point.co
            cowl.vertices[start+i].co = (side*x, y, z)

        # The wing has one extra station on the common folded edge.
        wing = bpy.data.objects['body_wing_'+suffix].data
        edge = wing.vertices
        edge[391].co = edge[390].co.lerp(edge[392].co, .875)
        # Close the triangular opening between the bonnet return and
        # the two short folds at the foot of the pillar.
        bm = bmesh.new()
        bm.from_mesh(wing)
        bm.verts.ensure_lookup_table()
        bm.faces.ensure_lookup_table()
        lip = bm.faces[674]
        a, b = bm.verts[386], bm.verts[387]
        for point in (roof[340], roof[341]):
            x, y, z = point.co
            c = bm.verts.new((side*x, y, z))
            face = bm.faces.new((a, b, c)[::side])
            face.copy_from(lip)
            b = c
        bm.normal_update()
        bm.to_mesh(wing)
        bm.free()
        wing.update()
    cowl.update()

    # The last two rows of the rubber seal turn under the bonnet.
    screen = bpy.data.objects['body_screen'].data
    for start in (134, 218):
        for i, drop in enumerate((7, 8, 8, 5, 4, 5, 5, 5)):
            screen.vertices[start+i].co.z -= drop/1000
    screen.update()
