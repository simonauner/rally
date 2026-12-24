"""Fair the Sora nose across the existing apertures. Dimensions in mm."""
import bpy
from mathutils import Vector


def spline(points, x):
    """Cubic Hermite interpolation, with level tangents at each end and extremum."""
    if x <= points[0][0]:
        return points[0][1]
    if x >= points[-1][0]:
        return points[-1][1]

    def slope(i):
        if i == 0 or i == len(points)-1:
            return 0
        a, b, c = points[i-1:i+2]
        left = (b[1]-a[1])/(b[0]-a[0])
        right = (c[1]-b[1])/(c[0]-b[0])
        return 2*left*right/(left+right) if left*right > 0 else 0

    i = next(i for i, p in enumerate(points) if p[0] >= x)
    a, b = points[i-1], points[i]
    span = b[0]-a[0]
    t = (x-a[0])/span
    return (a[1] + (b[1]-a[1])*t*t*(3-2*t)
            + span*t*(1-t)*((1-t)*slope(i-1)-t*slope(i)))


# Plan sections through the shoulder and the painted sill. The shoulder
# wraps farther forward than the sill at the indicator and wheel duct.
SHOULDER = [(0, 2033), (200, 2023), (380, 1999), (500, 1967), (600, 1929),
            (690, 1867), (755, 1808), (812, 1736), (855, 1650), (890, 1540)]
SILL = [(0, 2017), (200, 2009), (380, 1982), (500, 1942), (600, 1896),
        (690, 1837), (755, 1776), (812, 1701), (855, 1599), (880, 1520)]


def rebuild_front_bumper():
    mesh = bpy.data.objects['body_bumper_front'].data
    # Leave the folded returns inside the ducts and the lamp seats in place.
    skin = {i: p.material_index for p in mesh.polygons
            if not mesh.attributes['lip'].data[p.index].value for i in p.vertices}
    for i, material in skin.items():
        v = mesh.vertices[i].co
        x, depth, z = abs(v.x)*1000, -v.y*1000, v.z*1000
        if x >= 835 or z >= 31:
            continue
        splitter = material == mesh.materials.find('black')
        if splitter and z > -245:
            continue
        target = surface(x, z, splitter)
        weight = spline([(745, 1), (835, 0)], x)*spline([(13, 1), (31, 0)], z)
        # Keep the separate indicator seated in its original hole.
        r = ((x-693)**2 + (z+44)**2)**.5
        seat = spline([(33, 0), (85, 1)], r)
        v.y -= weight*seat*(target-depth)/1000
        # Differentiate the same sections for the exported shading normals.
        dx = surface(x+1, z, splitter) - surface(abs(x-1), z, splitter)
        dz = surface(x, z+1, splitter) - surface(x, z-1, splitter)
        normal = Vector((-dx if v.x >= 0 else dx, -2, -dz)).normalized()
        shade = mesh.attributes['shade'].data[i]
        shade.vector = Vector(shade.vector).lerp(normal, weight).normalized()
    mesh.update()


def surface(x, z, splitter):
    sill = spline(SILL, x)
    if splitter:
        target = sill + spline([(-335, 11), (-267, 20)], z)
    else:
        shoulder = spline(SHOULDER, x)
        target = spline([(-258, sill), (-232, sill+4), (-190, sill+10),
                         (-68, shoulder-5), (-11, shoulder), (1, shoulder-2),
                         (14, shoulder-10), (31, shoulder-48)], z)
        # Round the lower intake edge into the opening across the full
        # width, including the area hidden by the donor's number plate.
        target -= spline([(340, 1), (398, 0)], x)*spline(
            [(-249, 0), (-217, 3), (-190, 0), (-48, 0), (-28, 6), (-14, 0)], z)
    return target


def join_front_lip():
    """Close the recess behind the splitter without moving either visible edge."""
    import bmesh

    mesh = bpy.data.objects['body_bumper_front'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    # Both returns have an open edge at the centre, about 6 mm apart vertically.
    roots = sorted((v for v in bm.verts if abs(v.co.x) < .0005 and v.is_boundary
                    and -.270 < v.co.z < -.255), key=lambda v: -v.co.z)
    assert len(roots) == 2

    def trace(start, side):
        row = [start]
        while True:
            candidates = [e.other_vert(row[-1]) for e in row[-1].link_edges if e.is_boundary
                          and side*e.other_vert(row[-1]).co.x > 0 and e.other_vert(row[-1]) not in row
                          and -.270 < e.other_vert(row[-1]).co.z < -.240]
            if not candidates:
                break
            row.append(candidates[0])
        assert abs(row[-1].co.x) > .85
        return row

    seams = [tuple(trace(root, side) for root in roots) for side in (-1, 1)]
    close_returns(mesh, bm, seams)


def join_intake_walls():
    """Connect the flared painted return to the straight duct, up to both corner radii."""
    import bmesh

    mesh = bpy.data.objects['body_bumper_front'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    paint = mesh.materials.find('paint')
    seams = []
    for side in (-1, 1):
        rims = [v for v in bm.verts if v.is_boundary and .35 < side*v.co.x < .41
                and -1.96 < v.co.y < -1.91 and -.225 < v.co.z < -.02]
        rows = []
        for painted in (True, False):
            row = sorted((v for v in rims if all((f.material_index == paint) == painted
                                                for f in v.link_faces)), key=lambda v: -v.co.z)
            assert all(bm.edges.get(pair) for pair in zip(row, row[1:]))
            rows.append(row)
        seams.append(rows)
    close_returns(mesh, bm, seams)


def close_returns(mesh, bm, seams):
    black = mesh.materials.find('black')
    added = []
    for upper, lower in seams:
        # The two outlines have different spacing. Use the shorter diagonal
        # at each step, winding opposite the existing return at the shared edge.
        i = j = 0
        while i+1 < len(upper) or j+1 < len(lower):
            if j+1 == len(lower) or (i+1 < len(upper) and
                    (upper[i+1].co-lower[j].co).length < (lower[j+1].co-upper[i].co).length):
                a, b, c = upper[i], upper[i+1], lower[j]
                i += 1
            else:
                a, b, c = lower[j], lower[j+1], upper[i]
                j += 1
            edge = bm.edges.get((a, b))
            loop, = edge.link_loops
            face = bm.faces.new((b, a, c) if loop.vert == a else (a, b, c))
            face.material_index = black
            added.append(face)
    assert all(e.is_contiguous for f in added for e in f.edges if not e.is_boundary)
    bm.faces.index_update()
    indices = [f.index for f in added]
    bm.to_mesh(mesh)
    bm.free()
    for i in indices:
        mesh.attributes['lip'].data[i].value = True
    mesh.update()
