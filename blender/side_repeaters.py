"""Side repeaters on the finished front wings. Dimensions in millimetres."""
import bmesh
import bpy
from mathutils.bvhtree import BVHTree

from cast_lamp import unit

# Distance ahead of the origin, height, full width and height, superellipse power.
# The Hoshi road car alone has the amber lens (img-side-low-wing.JPG).
LAMPS = {
    'kvarn240': (563, 173, 55, 36, 6),
    'ljung1600': (545, 115, 58, 34, 7),
    'bayern3': (811, 6, 126, 35, 8),
    'henryTurbo4x4': (626, -32, 38, 38, 6),
    'hoshi4wd': (685, 214, 64, 42, 2.8),
    'soraRally': (754, 210, 66, 39, 2.2),
    'corbeauRally': (674, 32, 53, 30, 2),
    'arashiTurbo': (683, 150, 84, 43, 2.9),
}


def remove_old(bm, mesh):
    # The original insert is separate from the sheet metal. Include the
    # connected seal, even where it has a different material from the lens.
    amber = mesh.materials.find('amber')
    old = {v for f in bm.faces if f.material_index == amber for v in f.verts}
    stack = list(old)
    while stack:
        for edge in stack.pop().link_edges:
            for v in edge.verts:
                if v not in old:
                    old.add(v)
                    stack.append(v)
    assert len(old) < 100
    if old:
        bmesh.ops.delete(bm, geom=list(old), context='VERTS')


def fit_repeaters(model):
    forward, height, w, h, power = LAMPS[model]
    for side, tag in ((1, 'L'), (-1, 'R')):
        wing = bpy.data.objects['body_wing_'+tag].data
        paint = wing.materials.find('paint')
        skin = BVHTree.FromPolygons([v.co for v in wing.vertices],
                                    [p.vertices[:] for p in wing.polygons if p.material_index == paint])
        if model == 'hoshi4wd':
            name = 'body_repeater_'+tag+'@road'
            mesh = bpy.data.meshes.new(name)
            obj = bpy.data.objects.new(name, mesh)
            bpy.data.collections['Export'].objects.link(obj)
            obj['joins'] = 0
        else:
            mesh = wing
        bm = bmesh.new()
        bm.from_mesh(mesh)
        remove_old(bm, mesh)

        def fitting(offset, width, tall, exponent, sections):
            points, groups = unit((0, -forward-offset, height), (side, 0, 0), (0, 0, 1),
                                  (width/2, tall/2), sections, sides=20, power=exponent)
            verts = []
            for x, y, z in points:
                # The E30 housing rakes back below the swage line.
                if model == 'bayern3':
                    y -= (z-height)*.46
                hit = skin.ray_cast((side, y/1000, z/1000), (-side, 0, 0))[0]
                assert hit is not None, (model, tag, y, z)
                verts.append(bm.verts.new((hit.x+x/1000, y/1000, z/1000)))
            for colour, faces in groups.items():
                if mesh.materials.find(colour) == -1:
                    mesh.materials.append(bpy.data.materials[colour])
                slot = mesh.materials.find(colour)
                for face in faces:
                    bm.faces.new([verts[j] for j in face]).material_index = slot

        if model == 'bayern3':
            fitting(0, w, h, power, [(0, -4, 'black'), (1, -4, 'black'), (1, 4, 'dark'),
                                     (.89, 7, 'black'), (0, 7, 'black')])
            # Amber rear section with a short, exposed black leading end.
            fitting(-15, 80, 23, 5, [(0, 5, 'dark'), (1, 5, 'dark'), (1, 9, 'amber'),
                                      (.83, 12, 'amber'), (0, 14, 'amber')])
        elif model == 'corbeauRally':
            # Small clear oval in the narrow strip between the flare and door.
            fitting(0, w, h, power, [(0, -4, 'dark'), (1, -4, 'dark'), (1, 2, 'chrome'),
                                     (.83, 5, 'chrome'), (.62, 7, 'lamp'), ((.14, .38), 8, 'chrome'),
                                     (0, 9, 'dark')])
        else:
            fitting(0, w, h, power, [(0, -4, 'black'), (1, -4, 'black'), (1, 3, 'dark'),
                                     ((1-4/w, 1-4/h), 5, 'amber'), (.76, 9, 'amber'),
                                     (0, 11, 'amber')])
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
