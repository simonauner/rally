"""Fair the rear bumper from the sill below the lamps around to the wheel arches."""
import bmesh
import bpy
import numpy as np

from soraRally.quarters import basis


def rebuild_bumper():
    mesh = bpy.data.objects['body_bumper_rear'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    rim = {v for f in bm.faces if f[lip] for v in f.verts}
    # Exclude the recessed number plate floor and the rolled underside.
    verts = [v for v in bm.verts if v.co.z > -.105 and
             (abs(v.co.x) > .302 or v.co.y > 2.37 or v.co.z > .1)
             and any(not f[lip] for f in v.link_faces)]
    p = np.array([v.co[:] for v in verts])
    x, y, z = p.T
    fixed = np.array([v in rim for v in verts])
    angle = np.arctan2(abs(x), y-1.52)
    radius = np.hypot(x, y-1.52)

    # Unroll from the centre outwards. A guide spline through the crest
    # keeps the section rows level even round the tight outside corner.
    crest = (abs(z-.125) < .0005) & np.array([v.is_boundary for v in verts])
    # Carry the rail forward along the flank where the crest fades out.
    flank = np.array([[.824, 2.035], [.837, 1.95], [.852, 1.85],
                      [.867, 1.75], [.887, 1.65], [.90, 1.56]])
    ax, ay = flank.T
    t = np.r_[angle[crest], np.arctan2(ax, ay-1.52)]
    r = np.r_[radius[crest], np.hypot(ax, ay-1.52)]

    def guide(t):
        return basis(t/.09 + 3, 24)

    a = guide(np.r_[t, -t[t < .2]])
    bend = np.diff(np.eye(24), 2, axis=0)
    guide_net = np.linalg.solve(a.T@a + .022*bend.T@bend, a.T@np.r_[r, r[t < .2]])
    tilt = .65
    height = z - tilt*(radius-guide(angle)@guide_net)

    # Cubic section controls in mm, every 40 mm along the tilted section.
    # A shallow shelf, rounded nose and near-vertical skirt. The side
    # returns more steeply to meet the quarter just behind the wheel.
    rear = np.array([-110, -74, -45, -19, 0, 9, 10, 9, 3, -18, -55, -99, -145, -192, -239])
    flank_profile = np.array([-90, -60, -35, -14, 0, 7, 9, 7, 2, -11, -32, -58, -86, -115, -144])

    def surface(t, h):
        blend = np.clip((t-.75)/.36, 0, 1)
        blend = blend**2*(3-2*blend)
        section = basis((h+.16)/.04, len(rear))
        offset = ((section @ rear)*(1-blend) + (section @ flank_profile)*blend)/1000
        r = guide(t)@guide_net + offset
        return np.column_stack((r*np.sin(t), 1.52 + r*np.cos(t), h + tilt*offset))

    fitted = surface(angle, height)
    dt = surface(angle+.0001, height)-surface(angle-.0001, height)
    dh = surface(angle, height+.0001)-surface(angle, height-.0001)
    normals = np.cross(dh, dt)
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    fitted[:, 0] *= np.sign(x)
    normals[:, 0] *= np.sign(x)
    fade = np.clip((z+.075)/.11, 0, 1)*np.clip((y-1.78)/.19, 0, 1)
    fade *= np.clip((.3-height)/.055, 0, 1)
    fade *= np.maximum(np.clip((abs(x)-.29)/.055, 0, 1), np.clip((z-.08)/.045, 0, 1))
    for i, v in enumerate(verts):
        if v not in rim and not v.is_boundary:
            v.co = p[i] + fade[i]*np.clip(fitted[i]-p[i], -.004, .004)
        v[shade] = fade[i]*normals[i] + (1-fade[i])*np.array(v[shade][:])
    # Split the skirt at the two extra samples on the shelf's end seam.
    # This avoids T-junctions after the game rounds positions to millimetres.
    for side in (-1, 1):
        edge = [v for v in verts if v.is_boundary and v.co.x*side > .77
                and 2.058 < v.co.y < 2.09 and v.co.z > .118]
        for lo, mid, hi in ((.125, .131, .176), (.176, .193, .199)):
            target = min(edge, key=lambda v: abs(v.co.z-mid))
            segment = next(e for a in edge for e in a.link_edges if e.is_boundary
                           and abs(a.co.z-lo) < .001 and abs(e.other_vert(a).co.z-hi) < .001)
            _, added = bmesh.utils.edge_split(segment, segment.verts[0], .5)
            added.co = target.co
            added[shade] = target[shade]
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
