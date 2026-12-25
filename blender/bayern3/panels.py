"""Final press lines on the Bayern 3 panels. Sections are in Blender millimetres."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt


def refine():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        shoulder(bpy.data.objects['body_wing_'+suffix].data, side, True)
        shoulder(bpy.data.objects['body_quarter_'+suffix].data, side, False)
    front_apron()
    rear_apron()
    finish_deck()
    press_panels()


def shoulder(mesh, side, front):
    """Carry the arch shoulder to a fine point at each end (REC14995-11 1, 4, 12, 24)."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lip = mesh.attributes['lip'].data
    # Longitudinal stations, height of the crease, half-width at the
    # crease and slope above it. The outer wall is nearly upright.
    stations = ([
        (-1810, 130, 749, .44), (-1740, 143, 786, .56), (-1630, 161, 819, .76),
        (-1510, 179, 843, .91), (-1390, 195, 859, 1.05), (-1260, 209, 866, 1.10),
        (-1140, 220, 865, 1.00), (-1020, 230, 860, .80), (-910, 237, 853, .60),
        (-820, 242, 844, .40), (-750, 246, 837, .29)] if front else [
        (590, 242, 846, .20), (690, 247, 856, .36), (810, 252, 868, .54),
        (960, 258, 879, .78), (1120, 264, 885, .94), (1310, 271, 889, 1.06),
        (1460, 276, 885, .98), (1600, 280, 874, .83), (1740, 283, 856, .61),
        (1880, 286, 836, .41), (2010, 289, 820, .24), (2100, 291, 810, .16)])
    ys, heights, widths, slopes = zip(*stations)

    patch = set()
    for f in bm.faces:
        if lip[f.index].value or f.material_index or not all(v[shade].x*side > .1 for v in f.verts):
            continue
        coords = [v.co*1000 for v in f.verts]
        offsets = [p.z-np.interp(p.y, ys, heights) for p in coords]
        if any(ys[0]-20 < p.y < ys[-1]+20 and -50 < h < 60 for p, h in zip(coords, offsets)):
            patch.add(f)
        elif (min(offsets) < 48 and max(offsets) > -25 and
              max(p.y for p in coords) > ys[0]-10 and min(p.y for p in coords) < ys[-1]+10):
            patch.add(f)
    tree = BVHTree.FromPolygons([v.co*1000 for v in bm.verts], [[v.index for v in f.verts] for f in patch])
    edges, verts, constraints = boundary(patch)

    def sample(y, z):
        return tree.ray_cast((side*1100, y, z), (-side, 0, 0))[0]

    previous = {}
    for j, (y, z, width, slope) in enumerate(stations):
        a, b = max(j-1, 0), min(j+1, len(ys)-1)
        dy = ys[b]-ys[a]
        current = {}
        for h, fall, tilt in [(-59, -3, .04), (-19, -1, .05), (-4, 0, .09),
                              (1, 1, .53), (6, 5, 1), (32, 31, .98)]:
            p = sample(y, z+h)
            if p is None:
                continue
            x = width-fall*slope
            p.x = side*x
            along = (widths[b]-widths[a]-fall*(slopes[b]-slopes[a])+tilt*slope*(heights[b]-heights[a]))/dy
            v = bm.verts.new(p/1000)
            v[shade] = Vector((side, -along, tilt*slope)).normalized()
            current[h] = len(verts)
            if h in previous and h in (-4, 1, 6):
                constraints.append((previous[h], len(verts)))
            verts.append(v)
        previous = current

    stitch(bm, patch, edges, verts, constraints, lambda p: p.yz, sample, side)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def front_apron():
    """REC14995-11 6, 11 and 12: narrow intake dividers and a straight lower lip."""
    mesh = bpy.data.objects['body_valance'].data
    shade = mesh.attributes['shade'].data
    for v in mesh.vertices:
        x, y, z = v.co*1000
        u = abs(x)
        # Keep the air passages open all the way through the black returns.
        if u < 127 and -278 < z < -148:
            v.co.x = np.sign(x)*np.interp(u, [0, 57, 68, 73, 89, 95, 106, 127],
                                         [0, 67, 76, 78, 84, 86, 96, 127])/1000
        if u > 785 or z > -210 or not shade[v.index].vector.length:
            continue
        # Follow the lower perimeter in plan. Use one continuous slope
        # along each horizontal row to keep reflected lines straight.
        w = np.interp(u, [230, 320, 675, 773], [0, 1, 1, 0])
        if -280 < z < -218:
            edge = np.interp(u, [238, 317, 427, 526, 600, 650, 695, 727, 777],
                             [1963, 1952, 1933, 1908, 1880, 1853, 1824, 1800, 1739])
            inset = np.interp(-z, [218, 231, 291], [68, 64, 5])
            v.co.y += w*(inset-edge-y)/1000
        n = shade[v.index].vector
        tilt = np.interp(-z, [210, 218, 229, 252, 280, 292, 302, 312],
                         [-.08, .02, .44, .68, .68, .60, .46, .06])
        blend = np.interp(u, [0, 236, 280, 690, 790], [.35, .35, 1, 1, 0])
        blend *= np.interp(-z, [212, 232], [0, 1])
        turn = np.interp(u, [0, 320, 500, 600, 700, 790], [0, .14, .26, .44, .72, 1.5])
        shade[v.index].vector = n.lerp(Vector((np.sign(x)*turn, -1, tilt)).normalized(), blend).normalized()
    # Straighten the backs of the upper side passages. The cast
    # returns fold over one another behind the two narrow dividers.
    for first in (338, 702):
        for v in mesh.vertices[first:first+23]:
            rim = [mesh.vertices[k].co for e in mesh.edges if v.index in e.vertices[:]
                   for k in e.vertices if shade[k].vector.length]
            assert len(rim) == 2
            mid = (rim[0]+rim[1])*.5
            v.co.x, v.co.z = mid.x, mid.z
    mesh.update()

    # Retain the thin return under the grille, relaxing the reflection
    # at the two steep triangular corners of the painted shelf.
    bumper = bpy.data.objects['body_bumper_front'].data
    normals = bumper.attributes['shade'].data
    for v in bumper.vertices:
        x, y, z = v.co*1000
        if 388 < abs(x) < 432 and -1940 < y < -1900 and 0 < z < 30:
            n = normals[v.index].vector
            if n.z > .8:
                normals[v.index].vector = Vector((n.x, -.58, .81)).normalized()
    bumper.update()
    for side, suffix in ((1, 'L'), (-1, 'R')):
        fog_bezel(bpy.data.objects['foglight_'+suffix], mesh, side)


def fog_bezel(obj, apron, side):
    # Both cast openings and their original glass have the same 18
    # stations in winding order. Seat the glass just behind the surround.
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    glass = list(bm.verts)
    assert len(glass) == 18
    shade = bm.verts.layers.float_vector['shade']
    ring = [v.co.copy() for v in apron.vertices[83:101]]
    centre = Vector((604, -1825, -174))/1000
    # The bezel is part of the same open lamp insert. Inherit its
    # face data, including the cast's loose rim, when extending the glass.
    template = next(iter(bm.faces))
    prev = glass
    for scale, depth in ((.81, .007), (.86, .003), (.98, 0)):
        row = []
        for i, p in enumerate(ring):
            q = centre + (p-centre)*scale
            q.y = p.y + depth
            q.x -= depth*.4
            if scale == .81 and i == 0:
                # Ease the tight lower inboard corner into the glass plane.
                q.y += .005
            q.x *= side
            if scale == .81:
                v = glass[i]
                v.co = q-obj.location
                v[shade] = Vector((side*.29, -1, .08)).normalized()
            else:
                v = bm.verts.new(q-obj.location)
            row.append(v)
        if row != glass:
            for i in range(len(row)):
                for tri in ((row[i-1], row[i], prev[i]), (row[i-1], prev[i], prev[i-1])):
                    f = bm.faces.new(tri[::side], template)
                    f.material_index = obj.data.materials.find('black')
                    f.smooth = True
        prev = row
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def boundary(patch):
    edges = {e for f in patch for e in f.edges}
    border = [e for e in edges if sum(f in patch for f in e.link_faces) == 1]
    verts = sorted({v for e in border for v in e.verts}, key=lambda v: v.index)
    index = {v: i for i, v in enumerate(verts)}
    constraints = [tuple(index[v] for v in e.verts) for e in sorted(border, key=lambda e: e.index)]
    return edges, verts, constraints


def stitch(bm, patch, edges, verts, constraints, project, sample, side, material=None):
    """Reconnect new section lines to the original panel and its returns."""
    points = [project(v.co)*1000 for v in verts]
    xy, _, triangles, origins, _, _ = delaunay_2d_cdt(points, constraints, [], 0, .0001)
    assert len(xy) == len(points) and all(len(ids) == 1 for ids in origins)
    bmesh.ops.delete(bm, geom=list(patch), context='FACES_ONLY')
    for tri in triangles:
        centre = sum((xy[i] for i in tri), Vector((0, 0)))/3
        if sample(*centre) is not None:
            face = bm.faces.new([verts[origins[i][0]] for i in tri[::side]])
            face.smooth = True
            if material:
                face.material_index = material(face)
    bmesh.ops.delete(bm, geom=[e for e in edges if not e.link_faces], context='EDGES')


def rear_apron():
    """Lower bar and recessed right-hand towing eye, REC14995-11 4, 7 and 9."""
    mesh = bpy.data.objects['body_bumper_rear'].data
    mesh.materials.append(bpy.data.materials['red'])
    black = mesh.materials.find('black')
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lip = mesh.attributes['lip'].data
    patch = set()
    for f in bm.faces:
        if f.material_index or lip[f.index].value or not all(v[shade].y > .4 for v in f.verts):
            continue
        coords = [v.co*1000 for v in f.verts]
        if (min(p.x for p in coords) < 680 and max(p.x for p in coords) > -680
                and min(p.z for p in coords) < -29 and max(p.z for p in coords) > -60):
            patch.add(f)
        elif (min(p.x for p in coords) < -393 and max(p.x for p in coords) > -584
                and min(p.z for p in coords) < -38 and max(p.z for p in coords) > -150):
            patch.add(f)

    # Break the vertical bar into the receding apron below the strip.
    for v in bm.verts:
        x, y, z = v.co*1000
        n = v[shade]
        if y < 2250 or n.y < .5 or n.z > 0 or not -146 < z < -15:
            continue
        fade = np.interp(abs(x), [640, 760], [1, 0])
        v.co.y += fade*np.interp(-z, [15, 48, 62, 100, 146], [0, 7, 6, 2, 0])/1000
        slope = np.interp(-z, [15, 40, 50, 67, 140], [-.16, -.09, -.16, -.73, -.94])
        v[shade] = n.lerp(Vector((n.x, 1, slope)).normalized(), fade).normalized()

    edges, verts, constraints = boundary(patch)
    tree = BVHTree.FromPolygons([v.co*1000 for v in bm.verts], [[v.index for v in f.verts] for f in patch])

    def sample(x, z):
        return tree.ray_cast((x, 2550, z), (0, -1, 0))[0]

    # Keep the lower edge of the rubbing bar level across the rear.
    for z, inset, slope in ((-36, 0, -.10), (-42, 2, -.36), (-48, 7, -.75)):
        line = []
        for x in range(-640, 641, 80):
            p = sample(x, z)
            p.y = 2398-.000063*x*x-inset
            v = bm.verts.new(p/1000)
            v[shade] = Vector((.000126*x, 1, slope)).normalized()
            line.append(len(verts))
            verts.append(v)
        constraints.extend(zip(line, line[1:]))

    # The right side in a rear view is negative X. Roll the paint into
    # a black recess, narrowing the opening slightly toward the bottom.
    inside = set()
    for w, h, depth in ((78, 47, 0), (73, 43, 2), (69, 40, 9), (61, 34, 33)):
        ring = []
        for u, t in ((-w+6, -h), (w-6, -h), (w, -h+6), (w, h-6),
                     (w-6, h), (-w+6, h), (-w, h-6), (-w, -h+6)):
            x, z = -490+u*(1+.0009*t), -98+t
            p = sample(x, z)
            p.y = min(p.y, 2391-.000063*x*x + .85*(z+48)) - depth
            v = bm.verts.new(p/1000)
            if depth >= 2:
                inside.add(v)
            if not depth:
                v[shade] = Vector((-.09, 1, -.78 if t > 38 else -.87)).normalized()
            ring.append(len(verts))
            verts.append(v)
        constraints.extend(zip(ring, ring[1:]+ring[:1]))
    stitch(bm, patch, edges, verts, constraints, lambda p: p.xz, sample, -1,
           lambda f: black if all(v in inside for v in f.verts) else 0)

    # Horizontal loop tucked behind the opening, with a round section.
    from math import cos, sin, tau
    bm.verts.index_update()
    back = BVHTree.FromPolygons([v.co*1000 for v in bm.verts],
                                [[v.index for v in f.verts] for f in bm.faces if f.material_index == black])
    loops = []
    for i in range(20):
        a = tau*i/20
        row = []
        for j in range(8):
            b = tau*j/8
            x = -490+(26+5*cos(b))*cos(a)
            z = -107+5*sin(b)
            seat = back.ray_cast((x, 2400, z), (0, -1, 0))[0]
            y = seat.y+15+(10+5*cos(b))*sin(a)
            row.append(bm.verts.new(Vector((x, y, z))/1000))
        loops.append(row)
    for i, row in enumerate(loops):
        prev = loops[i-1]
        for j in range(len(row)):
            for tri in ((prev[j-1], row[j-1], row[j]), (prev[j-1], row[j], prev[j])):
                f = bm.faces.new(tri)
                f.material_index = mesh.materials.find('red')
                f.smooth = True
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def finish_deck():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        skirt(bpy.data.objects['body_sill_'+suffix].data, side)
    boot_lid()
    rear_wing(bpy.data.objects["wing"])


def skirt(mesh, side):
    """REC14995-11 1, 4 and 5. Sweep a shallow ramp into the rolled lower edge."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lip = mesh.attributes['lip'].data
    patch = {f for f in bm.faces if not lip[f.index].value and f.material_index == 0}
    edges, verts, constraints = boundary(patch)
    tree = BVHTree.FromPolygons([v.co*1000 for v in bm.verts], [[v.index for v in f.verts] for f in patch])

    def sample(y, z):
        return tree.ray_cast((side*1100, y, z), (-side, 0, 0))[0]

    # Between the untouched wheel returns the nose of the skirt turns
    # out quickly, then runs almost straight to the rear flare.
    stations = [-882, -855, -794, -672, -485, -266, -40, 210, 443, 624, 760, 878, 937, 970]
    top = [785, 789, 791, 794, 797, 801, 805, 810, 816, 821, 825, 832, 839, 843]
    crest = [813, 823, 830, 834, 837, 840, 844, 847, 850, 853, 855, 857, 855, 849]
    for h, fraction, tilt in [(-205, .07, .42), (-244, .83, .51), (-255, .98, .28),
                               (-264, 1, -.06), (-274, .89, -.84)]:
        row = []
        for j, y in enumerate(stations):
            width = crest[j]-top[j]
            x = top[j]+width*fraction
            z = h+np.interp(y, [-880, -680, 0, 800, 970], [-3, -2, 0, 2, 1])
            v = bm.verts.new(Vector((side*x, y, z))/1000)
            a, b = max(j-1, 0), min(j+1, len(stations)-1)
            slope = (crest[b]-crest[a])/(stations[b]-stations[a])
            v[shade] = Vector((side, -slope, tilt*min(1, width/36) if tilt > 0 else tilt)).normalized()
            row.append(len(verts))
            verts.append(v)
        constraints.extend(zip(row, row[1:]))
    stitch(bm, patch, edges, verts, constraints, lambda p: p.yz, sample, side)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def boot_lid():
    """REC14995-11 7, 9 and 23: rolled trailing edge and hardware over the plate."""
    mesh = bpy.data.objects['body_bootlid'].data
    shade = mesh.attributes['shade'].data
    for v in mesh.vertices:
        x, y, z = v.co*1000
        n = shade[v.index].vector
        if abs(x) > 655 or y < 2270 or z < 320:
            continue
        fade = np.interp(abs(x), [535, 655], [1, 0])
        if n.z > .95 and y > 2316-.00009*x*x:
            # The narrow turned edge against the rear face catches the sky.
            v.co.y += .0015*fade
            shade[v.index].vector = n.lerp(Vector((x*.00016, .41, .91)).normalized(), fade).normalized()
        elif n.y > .95:
            # Continue the slight crown over the former badge depression.
            ramp = np.interp(z, [327, 343, 380, 450, 484], [-.18, -.12, -.065, .012, .075])
            target = Vector((x*.00016, 1, ramp)).normalized()
            shade[v.index].vector = n.lerp(target, fade).normalized()
            if 332 < z < 465:
                v.co.y += fade*(2.322-.00000008*x*x-v.co.y)*.65

    mesh.materials.append(bpy.data.materials['chrome'])
    bm = bmesh.new()
    bm.from_mesh(mesh)
    black, chrome = (mesh.materials.find(n) for n in ('black', 'chrome'))

    def fitting(x, z, profile, steps=4):
        # Nested sections, from the mounting face to the exposed surface.
        # The key slot and rim share edges with the cylinder.
        from math import cos, sin, pi
        previous = None
        for y, w, h, r, material in profile:
            ring = []
            for j, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                for i in range(steps):
                    angle = (j+(i+.5)/steps)*pi/2
                    p = (x+sx*(w-r)+r*cos(angle), y, z+sz*(h-r)+r*sin(angle))
                    if r == 2:
                        # Keep the narrow slot legible on the millimetre grid.
                        k = i if sx == sz else 3-i
                        p = (x+sx*(6-1.6*k), y, z+sz*(2 if k else 1))
                    if previous is None:
                        p = (p[0], y-.10*(p[2]-305), p[2])
                    ring.append(bm.verts.new(Vector(p)/1000))
            if previous is None:
                centre = bm.verts.new(Vector((x, y-.10*(z-305), z))/1000)
                for i in range(len(ring)):
                    bm.faces.new((centre, ring[i-1], ring[i])).material_index = material
            else:
                for i in range(len(ring)):
                    for tri in ((previous[i-1], ring[i-1], ring[i]),
                                (previous[i-1], ring[i], previous[i])):
                        bm.faces.new(tri).material_index = material
            previous = ring
        centre = bm.verts.new(Vector((x, y, z))/1000)
        for i in range(len(ring)):
            bm.faces.new((centre, ring[i], ring[i-1])).material_index = material

    fitting(0, 305, [(2253.4, 43, 18, 7, black), (2270, 43, 18, 7, black),
                     (2273, 40, 15, 6, black), (2273, 12, 12, 12, black),
                     (2287, 12, 12, 12, black), (2290, 11, 11, 11, chrome),
                     (2290, 9, 9, 9, chrome), (2289, 8, 8, 8, black),
                     (2289, 6, 2, 2, chrome), (2287, 6, 2, 2, black)])
    for side in (-1, 1):
        fitting(side*148, 320, [(2253.4, 42, 4, 4, black), (2297, 42, 4, 4, black)], steps=2)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def rear_wing(obj):
    """Sweep the fins aft from the lid rails into the blade (photos 5, 7 and 9)."""
    mesh = obj.data
    for v in mesh.vertices:
        x, y, z = (v.co+obj.location)*1000
        u = abs(x)
        # Keep the underside of each foot seated in the rail. Pull in the
        # heel at the trailing edge and blend the upright into the blade.
        tip = np.interp(u, [0, 400, 580, 635, 685], [0, .35, .9, 1, 1])
        sweep = np.interp(z, [470, 520, 540, 560, 580, 599], [-14, -11, -6, 2, 9, 12])
        trailing = np.interp(y, [1990, 2110, 2280], [.45, .6, 1])
        y += tip*trailing*sweep
        # Taper the inside of the support. Maintain the arc in plan across
        # the blade and a soft radius where the leading edge meets the fin.
        inner = np.interp(u, [580, 636, 680], [0, 1, 0])
        x += np.sign(x)*(tip*np.interp(z, [470, 520, 565, 599], [4, 4, 14, 17])
                         + inner*np.interp(z, [470, 520, 575], [12, 12, 0]))
        # The rear view shows a thicker return than the raw cast. Retain
        # the original chord, with a slight crown between the two supports.
        blade = np.interp(z, [540, 575, 587, 599], [0, -7, -3, 1])
        z += blade+np.interp(z, [545, 580], [0, 1])*3*(1-tip)
        v.co = Vector((x, y, z))/1000-obj.location
    mesh.update()


def press_panels():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        door = bpy.data.objects['body_door_'+suffix].data
        wing = bpy.data.objects['body_wing_'+suffix].data
        quarter = bpy.data.objects['body_quarter_'+suffix].data
        # The shoulder already runs over both flares. Continue it beneath
        # the handle, leaving the rolled edges of the door in place.
        crease(door, side, [-666, -600, -460, -280, -85, 100, 265, 380, 455, 529], True)
        crease(wing, side, [-926, -867, -806, -742, -690])
        crease(door, side, [-666, -604, -470, -280, -85, 100, 265, 397, 506])
        crease(quarter, side, [537, 610, 700, 786, 858, 915, 978])
        side_fittings(door, wing, quarter, side)
        # Only the right quarter has a filler flap (photo 24).
        bpy.data.objects['body_quarter_'+suffix]['lopsided'] = 1

    bonnet_folds(bpy.data.objects["body_bonnet"].data)


def crease(mesh, side, stations, upper=False):
    """REC14995-11_5. Two shallow folds, the lower one just below the repeater."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lip = mesh.attributes['lip'].data

    def level(y):
        return 246 + .004*y if upper else -14 + .013*y

    patch = set()
    for f in bm.faces:
        if f.material_index or lip[f.index].value:
            continue
        coords = [v.co*1000 for v in f.verts]
        offsets = [p.z-level(p.y) for p in coords]
        if (min(offsets) < 23 and max(offsets) > -25 and
                max(p.y for p in coords) > stations[0]-5 and min(p.y for p in coords) < stations[-1]+5):
            patch.add(f)
    tree = BVHTree.FromPolygons([v.co*1000 for v in bm.verts], [[v.index for v in f.verts] for f in patch])
    edges, verts, constraints = boundary(patch)

    def sample(y, z):
        return tree.ray_cast((side*1100, y, z), (-side, 0, 0))[0]

    rows = [(-14, 0, .09), (-7, -.7, .07), (-2, .4, -.16), (3, 1.8, .06),
            (10, 1.1, .4), (15, 0, .29)] if upper else [
            (-21, 0, -.16), (-6, .6, -.15), (-3, 1.8, .04), (3, .1, .43),
            (7, -.6, .03), (21, 0, -.06)]
    for h, dx, tilt in rows:
        row = []
        for y in stations:
            z = level(y) + h
            p = sample(y, z)
            if p is None:
                continue
            p.x += side*dx
            v = bm.verts.new(p/1000)
            a, b = sample(y-5, z), sample(y+5, z)
            slope = side*(b.x-a.x)/10 if a and b else 0
            v[shade] = Vector((side, -slope, tilt)).normalized()
            row.append(len(verts))
            verts.append(v)
        constraints.extend(zip(row, row[1:]))
    stitch(bm, patch, edges, verts, constraints, lambda p: p.yz, sample, side)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def side_fittings(door, wing, quarter, side):
    """Project the trim onto the finished skin, including the rear arch curvature."""
    from math import cos, sin, tau

    def outline(w, h, r):
        for j, (sy, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for i in range(4):
                t = (j+i/3)*tau/4
                yield sy*(w-r)+r*cos(t), sz*(h-r)+r*sin(t)

    def trim(mesh, y, z, sections, cap=None, skew=0):
        for colour in [row[-1] for row in sections] + ([cap] if cap else []):
            if mesh.materials.find(colour) == -1:
                mesh.materials.append(bpy.data.materials[colour])
        bm = bmesh.new()
        bm.from_mesh(mesh)
        surface = BVHTree.FromPolygons([v.co*1000 for v in bm.verts],
                                       [[v.index for v in f.verts] for f in bm.faces if not f.material_index])
        loose = bm.faces.layers.bool['loose']

        def vertex(u, v, depth):
            p = surface.ray_cast((side*1100, y+u+skew*v, z+v), (-side, 0, 0))[0]
            p.x += side*depth
            return bm.verts.new(p/1000)

        def triangle(a, b, c, colour):
            f = bm.faces.new((a, b, c) if side > 0 else (a, c, b))
            f.material_index = mesh.materials.find(colour)
            f[loose] = True  # surface-mounted trim, open on its mounting face

        previous = None
        for shape, depth, colour in sections:
            ring = [vertex(u, v, depth) for u, v in shape]
            if previous:
                for i in range(len(ring)):
                    triangle(previous[i-1], previous[i], ring[i], colour)
                    triangle(previous[i-1], ring[i], ring[i-1], colour)
            previous = ring
        if cap:
            centre = vertex(sum(u for u, _ in shape)/len(shape), 0, depth)
            for i in range(len(ring)):
                triangle(ring[i-1], ring[i], centre, cap)
        bm.normal_update()
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()

    # Lock directly below the trailing end of the handle (photo 5).
    def circle(r):
        return [(r*cos(i*tau/16), r*sin(i*tau/16)) for i in range(16)]

    trim(door, 476, 230, [(circle(15), 1, 'black'), (circle(12), 3, 'black'),
                           (circle(8), 4, 'chrome')], 'dark')
    # The repeater has a dark forward end and a recessed amber pane.
    trim(wing, -812, 6, [(outline(64, 17, 7), 1, 'black'), (outline(62, 15, 6), 6, 'black'),
                          (outline(59, 13, 5), 7, 'dark'),
                          ([(u+17, v) for u, v in outline(40, 11, 5)], 8, 'black'),
                          ([(u+17, v) for u, v in outline(38, 9, 4)], 10, 'amber')], 'amber', -.43)
    if side < 0:
        # Fuel door on the right only, REC14995-11_24. Follow the curve
        # of the panel between the top of the bumper and the shoulder.
        def rim(w, h):
            points = list(outline(w, h, 19))
            return [a.lerp(b, i/5) for a, b in zip(map(Vector, points), map(Vector, points[1:]+points[:1]))
                    for i in range(5 if (b-a).length > 40 else 1)]

        inner = rim(79, 72)
        for p in inner:
            if p.x > 75 and abs(p.y) < 14:
                p.x -= 9
        trim(quarter, 1800, 171, [(rim(83, 76), 1.5, 'black'), (inner, 1.5, 'black')])


def bonnet_folds(mesh):
    """REC14995-11_8 and _11: sharpen the tapered sides of the existing crown."""
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lip = mesh.attributes['lip'].data

    def axis(y):
        return 410 + .125*y

    patch = set()
    for f in bm.faces:
        if f.material_index or lip[f.index].value or not all(v[shade].z > .55 for v in f.verts):
            continue
        coords = [v.co*1000 for v in f.verts]
        offsets = [abs(p.x)-axis(p.y) for p in coords]
        if (min(offsets) < 52 and max(offsets) > -52 and
                min(p.y for p in coords) < -890 and max(p.y for p in coords) > -1940):
            patch.add(f)
    tree = BVHTree.FromPolygons([v.co*1000 for v in bm.verts], [[v.index for v in f.verts] for f in patch])
    edges, verts, constraints = boundary(patch)

    def sample(x, y):
        return tree.ray_cast((x, y, 1000), (0, 0, -1))[0]

    # Sample both shoulders outside the old rounded transition. Carry their
    # height difference through a narrow roll with a softer foot on the flat.
    stations = [-1935, -1890, -1840, -1770, -1690, -1600, -1510, -1420,
                -1330, -1240, -1150, -1060, -980, -925, -895]
    sections = []
    for y in stations:
        x = axis(y)
        hi, lo = sample(x-42, y).z, sample(x+42, y).z
        drop = max(0, hi-lo-7)
        sections.append([hi, hi-1.6, hi-2.2-.08*drop, hi-3-.82*drop, lo+2.9, lo])
    for side in (-1, 1):
        for j, dx in enumerate((-42, -11, -5, 6, 14, 42)):
            row = []
            for i, y in enumerate(stations):
                a, b = max(0, i-1), min(len(stations)-1, i+1)
                slope = (sections[b][j]-sections[a][j])/(stations[b]-stations[a])
                drop = max(0, sections[i][0]-sections[i][-1]-7)
                tilt = (.05, .06, .12+.035*drop, .14+.046*drop, .15, .10)[j]
                v = bm.verts.new(Vector((side*(axis(y)+dx), y, sections[i][j]))/1000)
                v[shade] = Vector((side*tilt, -slope-.125*tilt, 1)).normalized()
                row.append(len(verts))
                verts.append(v)
            constraints.extend(zip(row, row[1:]))
    stitch(bm, patch, edges, verts, constraints, lambda p: p.xy, sample, 1)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
