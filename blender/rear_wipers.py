"""Parked rear wipers on the delivered glass and hatch, dimensions in mm."""
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from cast import rod, skinned


# Glass panel, spindle, blade ends in the rear view (car left, height).
# The Kaze blade runs up the shallow hatch, so use plan coordinates instead
# (car left, rearward). The Volpe arm crosses the glass below the roll cage.
PARKED = {
    'kaze18r': ('body_hatch', (-282, 2007), (-468, 1875), (-479, 1345)),
    'volpeTurbo': ('body_tailgate', (-197, 441), (-69, 486), (365, 488)),
    'brenner5t': ('body_backlight', (4, 550), (-143, 566), (-571, 562)),
    'ljung1600': ('body_bootlid', (49, 471), (115, 512), (395, 728)),
    'corbeauGt': ('body_bootlid', (96, 373), (-48, 442), (-535, 435)),
    'soraTurbo': ('body_backlight', (-103, 510), (-10, 527), (466, 523)),
}


def remove_insert(bm, mesh, model):
    # The original blades are disconnected black fittings in the hatch mesh.
    # Limit removal to complete islands within the old wiper's envelope.
    bounds = {
        'ljung1600': (5, 385, 440, 715, 32),
        'corbeauGt': (-540, 130, 350, 460, 168),
        'soraTurbo': (-165, 470, 515, 555, 128),
    }
    if model not in bounds:
        return
    xmin, xmax, low, high, count = bounds[model]
    black = mesh.materials.find('black')
    old = {v for v in bm.verts if xmin < v.co.x*1000 < xmax and low < v.co.z*1000 < high
           and all(f.material_index == black for f in v.link_faces)}
    # Exclude any connected part that continues outside the envelope, such
    # as the long black surround on the Ljung's rear window.
    while boundary := {v for v in old if any(e.other_vert(v) not in old for e in v.link_edges)}:
        old -= boundary
    assert len(old) == count, (model, len(old))
    bmesh.ops.delete(bm, geom=list(old), context='VERTS')


def fit_rear_wiper(model):
    panel, pivot, start, end = PARKED[model]
    screen = bpy.data.objects[panel]
    # Keep the Brenner's independently detachable wiper and its local origin.
    obj = bpy.data.objects['wiper_rear'] if model == 'brenner5t' else screen
    mesh = obj.data
    bm = bmesh.new()
    if obj == screen:
        bm.from_mesh(mesh)
        remove_insert(bm, mesh, model)
        bm.to_mesh(mesh)
        mesh.update()

    glass = screen.data
    tree = BVHTree.FromPolygons([screen.matrix_world @ v.co*1000 for v in glass.vertices],
                                [p.vertices[:] for p in glass.polygons])
    local = obj.matrix_world.inverted()
    black = mesh.materials.find('black')
    assert black >= 0

    def surface(xy):
        x, y = xy
        if model == 'kaze18r':
            hit, normal, face, _ = tree.ray_cast((x, y, 1500), (0, 0, -1))
        else:
            hit, normal, face, _ = tree.ray_cast((x, 3000, y), (0, -1, 0))
        assert hit is not None, (model, xy)
        return np.array(hit), np.array(normal), glass.materials[glass.polygons[face].material_index].name

    def add(vertices, faces):
        verts = [bm.verts.new(local @ (Vector(p)/1000)) for p in vertices]
        for face in faces:
            bm.faces.new([verts[j] for j in face]).material_index = black

    start, end = np.array(start), np.array(end)

    def blade(t):
        point, _, material = surface(start+t*(end-start))
        assert material == 'glass', (model, t, material)
        return point

    hub, _, mount = surface(pivot)
    if model == 'ljung1600':
        assert mount == 'black'  # Lower window surround, above the painted strip.
    clip, out, _ = surface((start+end)/2)
    assert out[1] > 0 and out[2] > 0

    def strip(path):
        sections = list(path)
        across = np.cross(out, sections[-1][0]-sections[0][0])
        across /= np.linalg.norm(across)
        rings = [[p+out*h+across*w for w, h in ((-r, lo), (r, lo), (r, hi), (-r, hi))]
                 for p, lo, hi, r in sections]
        vertices, bands, caps = skinned(rings)
        add(vertices, sum(bands, caps))

    # Rubber lip on the glass, sprung carrier and its central clip.
    strip((blade(t), -1, 8, 3) for t in np.linspace(0, 1, 17))
    profile = [(.06, 6), (.12, 11), (.23, 12), (.30, 7), (.38, 17), (.5, 20),
               (.62, 17), (.70, 7), (.77, 12), (.88, 11), (.94, 6)]
    strip((blade(t), h, h+6, 4) for t, h in profile)
    add(*rod(clip+18*out, clip+34*out, 9, 8)[:2])
    add(*rod(hub-8*out, hub+12*out, 18, 12)[:2])
    add(*rod(hub+9*out, hub+33*out, 12, 10)[:2])

    # The short heel rises clear of the lower window seal.
    def arm(t):
        point = hub+t*(clip-hub)
        if model == 'corbeauGt':
            # Turn parallel to the lower seal after the short angled heel.
            point[1:] = hub[1:]+min(1, t/.36)*(clip-hub)[1:]
        return point

    strip((arm(t), h-5, h+5, r)
          for t, h, r in ((0, 26, 10), (.18, 36, 10), (.28, 39, 7),
                          (.55, 42, 6), (.8, 37, 5), (1, 30, 5)))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
