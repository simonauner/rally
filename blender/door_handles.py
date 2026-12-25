"""Fit exterior lift handles to the finished door skins. Dimensions in millimetres."""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils.bvhtree import BVHTree


def remove_trim(bm, y, z, width, height, count):
    """Remove only complete, separate fittings inside the specified window."""
    inside = {v for v in bm.verts if abs(v.co.y*1000-y) < width and abs(v.co.z*1000-z) < height}
    keep = [v for v in inside if any(e.other_vert(v) not in inside for e in v.link_edges)]
    for v in keep:
        if v in inside:
            inside.remove(v)
            keep.extend(e.other_vert(v) for e in v.link_edges if e.other_vert(v) in inside)
    assert len(inside) == count, (y, z, len(inside))
    bmesh.ops.delete(bm, geom=list(inside), context='VERTS')


class Door:
    def __init__(self, mesh, side, y, z):
        self.mesh, self.side = mesh, side
        self.y, self.z = y, z
        self.bm = bmesh.new()
        self.bm.from_mesh(mesh)

    def sample_skin(self):
        # Sample only the sheet metal. The door curves both along the waist
        # and up towards the window, especially on the rear doors.
        paint = self.mesh.materials.find('paint')
        self.bm.verts.index_update()
        self.skin = BVHTree.FromPolygons([v.co for v in self.bm.verts],
                                         [[v.index for v in f.verts] for f in self.bm.faces
                                          if f.material_index == paint])

    def point(self, u, h, depth):
        y, z = (self.y+u)/1000, (self.z+h)/1000
        hit = self.skin.ray_cast((self.side, y, z), (-self.side, 0, 0))[0]
        assert hit is not None, (self.mesh.name, y, z)
        return self.bm.verts.new((hit.x+self.side*depth/1000, y, z))

    def face(self, verts, colour):
        if self.mesh.materials.find(colour) == -1:
            self.mesh.materials.append(bpy.data.materials[colour])
        face = self.bm.faces.new(verts if self.side > 0 else verts[::-1])
        face.material_index = self.mesh.materials.find(colour)

    def shell(self, u, h, sections, power=.68, taper=0, n=16):
        """Closed fitting with rounded shoulders. Each section gives half-width,
        half-height, stand-off and colour of the band leading up to it."""
        def curve(t):
            return abs(t)**power * (-1 if t < 0 else 1)

        prev = None
        for w, r, depth, colour in sections:
            ring = []
            for j in range(n):
                t = tau*j/n
                a, b = curve(cos(t)), curve(sin(t))
                ring.append(self.point(u+w*a, h+r*b*(1+taper*a), depth))
            if prev is None:
                centre = self.point(u, h, depth)
                for j in range(n):
                    self.face([centre, ring[j], ring[j-1]], colour)
            else:
                for j in range(n):
                    self.face([prev[j-1], prev[j], ring[j], ring[j-1]], colour)
            prev = ring
        centre = self.point(u, h, depth)
        for j in range(n):
            self.face([centre, ring[j-1], ring[j]], colour)

    def lock(self, u, h, base):
        self.shell(u, h, [(11, 11, base, 'black'), (11, 11, base+3, 'dark'),
                          (8, 8, base+5, 'chrome')], power=1, n=12)
        self.shell(u, h, [(2, 5, base+4, 'black'), (2, 5, base+6, 'black')], power=.55, n=8)

    def save(self):
        self.bm.to_mesh(self.mesh)
        self.bm.free()
        self.mesh.update()


def lift_handle(door, model, front):
    # The Hoshi narrows towards the nose, the Kaze towards the tail.
    # Arashi has an elliptical bezel. Sora II has a second slot above the pull.
    w, r, power, taper, old = {
        'hoshi4wd': (94, 38, .72, .19, 12),
        'kaze18r': (90, 34, .78, -.21, 96),
        'arashiTurbo': (98, 40, 1, 0, 137 if front else 141),
        'soraRally': (91, 36, .65, .04, 12),
    }[model]
    remove_trim(door.bm, door.y, door.z, 110, 50, old)
    door.sample_skin()
    door.shell(0, 0, [(w, r, -3, 'dark'), (w, r, 2, 'dark'),
                      (w-3, r-3, 4, 'dark'), (w-8, r-7, 6, 'paint')], power, taper, 24)
    sora = model == 'soraRally'
    key = front and not sora
    u = -13 if key else 0
    span = w - (31 if key else 20)
    if sora:
        door.shell(0, 13, [(47, 11, 4, 'dark'), (45, 10, 8, 'dark')])
    # Roll the lower edge back into a shallow finger cup behind the flap.
    door.shell(u, -9, [(span, 15, 4, 'paint'), (span-3, 14, 10, 'paint'),
                       (span-8, 10, 8, 'dark')], .76)
    door.shell(u, 1 if sora else 9, [(span+2, 12, 5, 'paint'), (span, 12, 13, 'paint'),
                                     (span-5, 9, 17, 'paint')], .60, taper)
    if key:
        door.lock(w-23, -3, 5)


def fit_handles(model):
    doors = {
        'hoshi4wd': [('', 500, 272)],
        'kaze18r': [('', 680, 320)],
        'soraRally': [('_front', 185, 372), ('_rear', 1135, 412)],
        'arashiTurbo': [('_front', 393, 292), ('_rear', 1277, 317)],
        'bayern3': [('', 415, 296)],
        'kvarn240': [('_front', 294, 309), ('_rear', 1148, 309)],
    }
    for side, suffix in ((1, '_L'), (-1, '_R')):
        for end, y, z in doors[model]:
            mesh = bpy.data.objects['body_door'+end+suffix].data
            door = Door(mesh, side, y, z)
            if model == 'bayern3':
                door.sample_skin()
                door.lock(58, -64, -2)
            elif model == 'kvarn240':
                remove_trim(door.bm, y, z, 75, 20, 44 if end == '_front' else 40)
                door.sample_skin()
                door.shell(0, 0, [(70, 25, -3, 'black'), (70, 25, 8, 'black'),
                                  (66, 21, 12, 'dark'), (61, 17, 10, 'black')], .36)
                door.shell(0, 8, [(62, 10, 8, 'black'), (61, 10, 16, 'dark'),
                                 (58, 8, 18, 'chrome')], .36)
                # The lock is below the horizontal rubbing strip on both 240s.
                if end == '_front':
                    remove_trim(door.bm, 348, 275, 16, 15, 49)
                    door.lock(54, -114, -2)
            else:
                lift_handle(door, model, end != '_rear')
            door.save()
