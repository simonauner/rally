"""Exterior mirrors in Blender world coordinates (mm), retaining the loose parts' pivots."""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector


def curve(a, power):
    return abs(a)**power * (-1 if a < 0 else 1)


def housing(x, y, z, width, height, depth, sweep, rise, taper, power, colour):
    """From the domed nose to the turned back edge, gasket and planar glass.
    The outboard end sweeps back and changes height across the mirror."""
    def loop(w, h, back, offset=0, lift=0):
        points = []
        for j in range(24):
            u = curve(cos(tau*j/24), power)
            v = curve(sin(tau*j/24), power)
            a = offset + w*u
            points.append((x+a, y+back+sweep*a, z+lift+rise*a+h*v*(1+taper*u)))
        return points

    w, h = width/2, height/2
    rings = [(loop(w*a, h*b, -depth*d, -w*offset, h*lift), colour) for a,b,d,offset,lift in [
        (.18,.18,1,.26,-.04), (.42,.44,.95,.23,-.03), (.68,.70,.82,.16,0),
        (.88,.89,.61,.08,.01), (.98,.98,.37,.02,.01), (1,1,.16,0,0)]]
    rings.extend([(loop(w-1, h-1, -5), colour), (loop(w-4, h-4, 0), colour),
                  (loop(w-8, h-8, 0), colour), (loop(w-10, h-10, -5), 'black'),
                  (loop(w-13, h-13, -5), 'black')])
    return rings


def mount(sections, colour, power=.75, rake=0):
    """Transverse sections of the foot. Each row gives its centre and two radii."""
    return [([(x, y+w*curve(cos(tau*j/16), power)+rake*h*sin(tau*j/16), z+h*curve(sin(tau*j/16), power))
              for j in range(16)], colour) for x,y,z,w,h in sections]


def build(obj, side, shell, base):
    mesh = obj.data
    inv = obj.matrix_world.inverted()
    bm = bmesh.new()

    def solid(rings, end):
        faces = []

        def face(vertices, colour, smooth=False):
            if mesh.materials.find(colour) == -1:
                mesh.materials.append(bpy.data.materials[colour])
            f = bm.faces.new(vertices)
            f.material_index = mesh.materials.find(colour)
            f.smooth = smooth
            faces.append(f)

        def cap(row, colour):
            centre = bm.verts.new(sum((v.co for v in row), Vector())/len(row))
            for j in range(len(row)):
                face((row[j-1], row[j], centre), colour)

        prev = None
        for points, colour in rings:
            row = [bm.verts.new(inv @ (Vector((side*x, y, z))/1000)) for x,y,z in points]
            if prev is None:
                cap(row, colour)
            else:
                for j in range(len(row)):
                    face((prev[j-1], prev[j], row[j], row[j-1]), colour, colour != 'black')
            prev = row
        cap(row, end)
        bmesh.ops.recalc_face_normals(bm, faces=faces)

    solid(housing(*shell), 'glass')
    solid(base, base[-1][1])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def fit_mirrors(model):
    # Anchor the root in the existing sail, with the narrow end inside the casing.
    if model == 'kaze18r':
        shell = (873,-165,403,174,116,122,.32,.04,.04,.64,'paint')
        base = mount([(750,-274,362,60,35),(768,-274,362,57,31),(792,-260,355,47,19),
                      (819,-249,354,38,14),(842,-245,367,28,18)], 'paint', rake=.55)
    elif model == 'hoshi4wd':
        shell = (857,-225,470,158,105,98,.30,.02,-.07,.75,'paint')
        base = mount([(727,-319,449,34,25),(751,-319,449,33,23),(767,-310,447,29,17),
                      (790,-299,448,27,15),(814,-288,451,25,18)], 'paint')
    elif model == 'arashiTurbo':
        shell = (850,-216,461,160,119,124,.32,.03,-.08,.67,'paint')
        base = mount([(693,-323,435,66,50),(742,-327,435,68,50),(766,-323,424,56,33),
                      (792,-301,414,43,20),(817,-290,427,34,25)], 'paint', rake=.72)
        # Follow the inward slope of the front window, with the root just
        # inside the sail even at the upper end of the triangular mounting.
        for j, slope in enumerate((.42, .24)):
            points, colour = base[j]
            base[j] = ([(x-slope*(z-435), y, z) for x,y,z in points], colour)
    elif model == 'soraRally':
        shell = (830,-353,496,130,112,115,.32,.31,-.23,.83,'dark')
        base = mount([(736,-444,478,49,60),(759,-444,478,45,57),(780,-438,479,38,47),
                      (805,-429,481,35,39)], 'dark', rake=.48)
    elif model == 'henryHatch':
        shell = (875,-480,493,152,112,112,.26,.02,-.18,.94,'paint')
        base = mount([(747,-555,477,64,62),(768,-553,476,61,59),(786,-561,469,39,43),
                      (802,-558,468,36,32),(828,-551,476,32,33)], 'paint', rake=.49)
    elif model == 'corbeauGt':
        shell = (832,-162,384,137,89,80,.30,.035,.04,.61,'rubber')
        # Concertina gaiter on the 205, tapering into the outer housing.
        sections = [(696,-215,357,26,29)]
        for j in range(5):
            r = 28-2*j
            sections.extend([(710+10*j,-215,360+3*j,r,r),(715+10*j,-215,361+3*j,r-4,r-4)])
        base = mount(sections+[(778,-211,375,20,19)], 'dark')
    else:
        raise ValueError(model)

    for side, tag in [(1,'L'),(-1,'R')]:
        if model == 'henryHatch' and side < 0:  # single left mirror in the rally photos
            continue
        build(bpy.data.objects['mirror_'+tag], side, shell, base)
