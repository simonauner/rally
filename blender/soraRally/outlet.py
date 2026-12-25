"""Sora II rear plate recess, heat shield and open tailpipe. Dimensions in mm."""
from math import cos, sin, pi
import bmesh
import bpy
from mathutils import Vector


def rounded(w, h, r):
    for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
        for j in range(4):
            t = (i + j/3)*pi/2
            yield sx*(w-r) + r*cos(t), sz*(h-r) + r*sin(t)


def rebuild_outlet():
    for name in ('exhaust', 'body_bumper_rear'):
        obj = bpy.data.objects[name]
        mesh = obj.data
        local = obj.matrix_world.inverted()
        bm = bmesh.new()
        bm.from_mesh(mesh)

        def cap(ring, slot):
            centre = bm.verts.new(sum((v.co for v in ring), Vector()) / len(ring))
            for j in range(len(ring)):
                bm.faces.new((centre, ring[j-1], ring[j])).material_index = slot

        def loft(sections, smooth=False, capped=True):
            prev = None
            for material, points in sections:
                if mesh.materials.find(material) < 0:
                    mesh.materials.append(bpy.data.materials[material])
                slot = mesh.materials.find(material)
                ring = [bm.verts.new(local @ (Vector(p)/1000)) for p in points]
                if prev is None:
                    if capped:
                        cap(ring, slot)
                else:
                    for j in range(len(ring)):
                        f = bm.faces.new((prev[j-1], ring[j-1], ring[j], prev[j]))
                        f.material_index = slot
                        f.smooth = smooth
                prev = ring
            if capped:
                cap(ring[::-1], slot)

        def rect(y, w, h, r, x=0, z=-39):
            if w == h == r:
                return [(x+r*cos(i*pi/4), y, z+r*sin(i*pi/4)) for i in range(8)]
            return [(x+u, y, z+v) for u, v in rounded(w, h, r)]

        if name == 'exhaust':
            # Retain the loose part's pivot and meet the existing underfloor
            # tube at (-400, 1870, -266) with a rising, oval rear silencer.
            bm.clear()

            def pipe(y, r, x=-555, z=-88, width=None):
                return [(x+(width or r)*cos(i*pi/12), y, z+r*sin(i*pi/12)) for i in range(24)]

            loft([('dark', pipe(1862, 28, -400, -266)),
                  ('dark', pipe(1920, 29, -415, -225)),
                  ('dark', pipe(1950, 53, -435, -191, 84)),
                  ('dark', pipe(1960, 56, -440, -187, 90)),
                  ('dark', pipe(2124, 56, -483, -144, 90)),
                  ('dark', pipe(2136, 51, -487, -141, 81)),
                  ('dark', pipe(2150, 34, -503, -137))], smooth=True)
            # The game averages the last 20 mm for fumes and backfires.
            loft([('dark', pipe(2140, 32, -503, -137)),
                  ('dark', pipe(2185, 33, -535, -112)),
                  ('chrome', pipe(2240, 40)),
                  ('chrome', pipe(2360, 41)),
                  ('chrome', pipe(2363, 40)),
                  ('chrome', pipe(2363, 38)),
                  ('dark', pipe(2359, 37)),
                  ('black', pipe(2280, 36))], smooth=True)
        else:
            # Remove the old rectangular black plug behind the cut-out.
            black = mesh.materials.find('black')
            plug = [v for v in bm.verts if all(f.material_index == black for f in v.link_faces)
                    and -.66 < v.co.x < -.46 and 2.26 < v.co.y < 2.30]
            bmesh.ops.delete(bm, geom=plug, context='VERTS')
            for v in bm.verts:
                x, y, z = v.co*1000
                # Narrow the opening along the curve of the bumper. Fade the
                # displacement out before the lamp and the lower rolled edge.
                if -805 < x < -355 and y > 2100 and z < 40:
                    fade = min(1., (805+x)/115, (-355-x)/110, (40-z)/80, (y-2100)/125)
                    shift = 555 + .65*(-x-585) + x
                    v.co.x -= shift*fade/1000
                    v.co.y -= shift*fade*max(.12, (-x-460)/290)/1000
                # Return the recess floor into the lower lip.
                if abs(x) < 293 and 2351 < y < 2356 and z < -65:
                    v.co.y -= .028*((-z-65)/65)**2
            # A rolled metal shield with a through-hole. Keep the centre
            # clear when the exhaust breaks away from the car.
            def shield(y, w, h):
                # Tuck the outer corner into the bumper return. The lower edge
                # rises to the plate side (-129 mm), dipping only under the bore.
                edge = [(-555+u, y, -102+v) for u, v in rounded(w, h, 14)][:8]
                inset = 89 - w
                for u, z, depth in [(-82, -111, 12), (-74, -129, 10),
                                    (-54, -137, 5), (-20, -143, 1),
                                    (20, -143, 0), (54, -133, 0),
                                    (74, -128, 0), (84, -111, 0)]:
                    edge.append((-555+u*(1-inset/85), y-depth, z+inset))
                return edge

            def bore(y):
                return [(-555+48*cos((i+.5)*pi/8), y, -88+48*sin((i+.5)*pi/8)) for i in range(16)]

            loft([('dark', shield(2250, 89, 69)),
                  ('chrome', shield(2260, 89, 69)),
                  ('chrome', shield(2264, 85, 65)),
                  ('chrome', bore(2264)),
                  ('dark', bore(2250))], capped=False)
            # Shallow painted return inside the recess and a dark mounting pad.
            loft([('paint', rect(2341, 287, 85, 15, z=-24)),
                  ('paint', rect(2356, 282, 80, 12, z=-24)),
                  ('paint', rect(2359, 274, 74, 10, z=-24))])
            if 'yellow_plate' not in bpy.data.materials:
                bpy.data.materials.new('yellow_plate').diffuse_color = (1, .56, .02, 1)
            # Blank competition plate, fine perimeter line and a lamp above.
            loft([('black', rect(2357, 265, 59, 9)),
                  ('black', rect(2361, 265, 59, 9)),
                  ('yellow_plate', rect(2363, 260, 55, 7)),
                  ('yellow_plate', rect(2364, 254, 49, 5)),
                  ('black', rect(2364, 251, 46, 4)),
                  ('yellow_plate', rect(2365, 249, 44, 3))])
            loft([('black', rect(2351, 28, 13, 4, z=55)),
                  ('dark', rect(2379, 22, 9, 3, z=55))])
            for x in (-233, 233):
                loft([('black', rect(2364, 5, 5, 5, x)),
                      ('chrome', rect(2368, 3, 3, 3, x))])
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
