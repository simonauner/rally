"""Volpe rally bumper fittings on the delivered shell. Coordinates in mm, z forward."""
import bpy
import bmesh
from mathutils import Vector


def rally_bumper():
    mesh = bpy.data.objects['body_bumper_front'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    first, first_vertex = len(bm.faces), len(bm.verts)
    for name in ('dark', 'chrome'):
        if name not in mesh.materials:
            mesh.materials.append(bpy.data.materials[name])

    def vertex(x, h, z):
        return bm.verts.new(Vector((x, -z, h))*.001)

    def face(row, colour):
        f = bm.faces.new(row)
        f.material_index = mesh.materials.find(colour)
        return f

    def loft(rows, colour, closed=True):
        for a, b in zip(rows, rows[1:]):
            for j in range(len(a)):
                face([a[j-1], a[j], b[j], b[j-1]], colour)
        if closed:
            face(rows[0], colour)
            face(rows[-1], colour)

    # img-rally-front and img-rally-grill-detail. Four open bays, with
    # vertical webs turning into the bumper just ahead of the cooler.
    for x in (-202, 0, 202):
        rows = []
        for h, z in ((-145, 1790), (-77, 1801), (-5, 1820)):
            rows.append([vertex(x+u, h, z+dz) for u, dz in
                         ((-14, -52), (-14, -3), (-11, 0), (11, 0), (14, -3), (14, -52))])
        loft(rows, 'paint')
    for h in range(-134, -8, 15):
        loft([[vertex(x, h+dh, z) for dh, z in ((-2, 1734), (-2, 1745), (2, 1745), (2, 1734))]
              for x in (-348, 348)], 'dark')

    # The rally car has a recessed square screen in each lower corner
    # instead of a fog lamp. The lip follows the sweep and rake of the shell.
    for side, suffix in ((1, 'L'), (-1, 'R')):
        bpy.data.objects.remove(bpy.data.objects['foglight_'+suffix], do_unlink=True)

        def rim(w, r, depth):
            result = []
            for u, v in ((-w+5, r), (w-5, r), (w, r-5), (w, -r+5),
                         (w-5, -r), (-w+5, -r), (-w, -r+5), (-w, r-5)):
                result.append(vertex(side*(520+u), -196+v, 1753-.10*u+.25*v+depth))
            return result

        rows = [rim(83, 58, -16), rim(85, 60, 10), rim(82, 57, 14),
                rim(69, 46, 14), rim(66, 43, 11), rim(62, 39, -22)]
        loft(rows, 'paint', closed=False)
        face(rows[-1], 'dark')
        # Remove the road car's coarse slats. Keep the recessed backing
        # and the outboard amber lens on the original detachable unit.
        lamp = bpy.data.objects['blinker_'+suffix]
        b = bmesh.new()
        b.from_mesh(lamp.data)
        dark = lamp.data.materials.find('dark')
        # Slat strips also have internal edges. Only remove components
        # disconnected from the black reveal and amber lens.
        keep = {v for f in b.faces if f.material_index != dark for v in f.verts}
        pending = list(keep)
        while pending:
            for e in pending.pop().link_edges:
                for v in e.verts:
                    if v not in keep:
                        keep.add(v)
                        pending.append(v)
        bmesh.ops.delete(b, geom=[v for v in b.verts if v not in keep], context='VERTS')
        b.to_mesh(lamp.data)
        b.free()

    # Folded sump guard from img-rally-front-detail. Turn the outer edges
    # up and carry the four pressed ribs underneath the lower lip.
    def guard(x, lift):
        return [vertex(x, y+lift, z) for y, z in
                ((-311, 1790), (-324, 1790), (-353, 1630),
                 (-353, 1360), (-345, 1360), (-345, 1629))]
    tray = [guard(x, lift) for x, lift in ((-394, 42), (-337, 0), (337, 0), (394, 42))]
    loft(tray, 'chrome', closed=False)
    for row in (tray[0], tray[-1]):
        # Split the concave end at the fold.
        face([row[i] for i in (0, 1, 2, 5)], 'chrome')
        face(row[2:6], 'chrome')
    for x in (-240, -80, 80, 240):
        loft([[vertex(x+u, h+dh, z) for u, dh in
               ((-26, 4), (-18, -8), (18, -8), (26, 4))]
              for h, z in ((-324, 1790), (-353, 1630), (-353, 1420))], 'chrome')

    new = list(bm.faces)[first:]
    bmesh.ops.triangulate(bm, faces=new)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces)[first:])
    bm.to_mesh(mesh)
    bm.free()
    for i in range(first, len(mesh.polygons)):
        mesh.attributes['lip'].data[i].value = True
    for i in range(first_vertex, len(mesh.vertices)):
        mesh.attributes['bridged'].data[i].value = True
    mesh.update()
