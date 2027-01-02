"""The houses beside the stages and the roads on the map around them, from OpenStreetMap -> src/physics/real/roadside.ts.
Usage, from the repo root: python3 -I tools/stages/roadside.py [stages...] > src/physics/real/roadside.ts  (all if none given)

The map data is read from the geodata folder ($RALLY_GEO): <stage>/map.osm from the
pipeline's 'osm' step, or else <stage>/roadside.json (or tile_*.osm from the OSM API), taken from the extract of
Sweden (osm.py) once and kept there. Each part's objects are placed in the part's own frame by fitting route.json onto
the part's road in src/physics/real/*.ts, so they line up with the road the game drives even where the pipeline's
origin differs.

- houses: each building's footprint as its smallest rectangle: centre, yaw, half length and depth, and a kind.
- turns: the turning places (highway=turning_circle or turning_loop) on the part's road, moved onto its centre line;
  the game widens the road into a round gravel pad there.
- ways: the map's roads around the part out to ROAD_FAR m, whole: chained on through junctions where the same road
  carries on, including those the stage runs on. Each with its width (its type's, or for a paved road wider as the laser
  scan measures it: a 13 m main road with its wide shoulders is drawn as one), surface by widths.py's rules and class
  (rank). The game makes the stage's crossing roads, closures and junctions from them (stage.ts). Reads the scan as
  lidar.py does (its login for blocks not kept yet).
"""
import json, math, os, re, sys
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from landmarks import STAGES
from osm import GEO, elements, route_box
from widths import WIDTH, surface_letter
from lidar import FLAT_MAX, road_width, sweref

# The game's roads are about this much wider than the flat top the laser scan measures (widths.py: forest tracks
# measure about 5 m and are 6 m in the game).
WIDER = 1


def paved_width(sp, back):
    """The flat top's width (m) of a road along the line sp, the median over cross-sections every 5 m from 20 m along it to
    its end, or None where fewer than 5 find a road or it lies level with the ground beside it."""
    ws = []
    for a, b in zip(sp, sp[1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < 1: continue
        for k in range(int(L // 5) + 1):
            x, z = a[0] + (b[0] - a[0]) * k * 5 / L, a[1] + (b[1] - a[1]) * k * 5 / L
            if math.hypot(x - sp[0][0], z - sp[0][1]) < 20: continue
            (E0, N0), (E1, N1) = sweref(*back(x, z)), sweref(*back(x + (b[0] - a[0]) / L, z + (b[1] - a[1]) / L))
            ux, uy = E1 - E0, N1 - N0; n = math.hypot(ux, uy) or 1
            w = road_width(E0, N0, -uy / n, ux / n)
            if w is not None: ws.append(w)
    if len(ws) < 5: return None
    w = sorted(ws)[len(ws) // 2]
    return w if w <= FLAT_MAX else None

REAL = os.path.join(HERE, '../../src/physics/real')
# Buildings out to this far from the stage (m), a little short of where the fog closes in.
FAR = 220
ROAD_FAR = 300
# A building's walls stand at least this far from the middle of the road (m): off the road and its verge.
WALL = 6.5
TURNS = ('turning_circle', 'turning_loop')


def parse_osm(files):
    """[(tags, [(lat, lon)...])] of the ways in OSM XML files, and of the turning places as single points. A way's id is
    its tag '@id'."""
    nodes, ways, turns = {}, {}, {}
    for f in files:
        root = ET.parse(f).getroot()
        for n in root.iter('node'):
            nodes.setdefault(n.get('id'), (float(n.get('lat')), float(n.get('lon'))))
            t = {x.get('k'): x.get('v') for x in n.iter('tag')}
            if t.get('highway') in TURNS: turns.setdefault(n.get('id'), (t, [nodes[n.get('id')]]))
        for w in root.iter('way'): ways.setdefault(w.get('id'), w)
    return [({'@id': w.get('id'), **{x.get('k'): x.get('v') for x in w.iter('tag')}}, [nodes[r.get('ref')] for r in w.iter('nd') if r.get('ref') in nodes]) for w in ways.values()] + list(turns.values())


def drawn_houses(name):
    """The buildings the map lacks, from <stage>/houses.json (by hand or by footprints.py), as osm() gives the map's."""
    path = os.path.join(HERE, name, 'houses.json')
    if not os.path.exists(path): return []
    return [({'@id': str(h['id']), 'building': h.get('building', 'yes'), **({'@facade': 'falu', '@roof': h['roof']} if 'roof' in h else {})}, [tuple(p) for p in h['footprint']]) for h in json.load(open(path))['houses']]


def osm(name, route):
    """The stage's map data with the buildings it lacks (drawn_houses)."""
    return map_data(name, route) + drawn_houses(name)


def map_data(name, route):
    """The stage's map data: the pipeline's map.osm, else what was saved before (roadside.json from Overpass or the
    extract, or tiles from the OSM API), else the buildings and roads around the route from the extract of Sweden."""
    D = os.path.join(GEO, name); os.makedirs(D, exist_ok=True)
    if os.path.exists(D + '/map.osm'): return parse_osm([D + '/map.osm'])
    files = sorted(os.path.join(D, f) for f in os.listdir(D) if f.startswith('tile_'))
    if files: return parse_osm(files)
    if not os.path.exists(D + '/roadside.json'):
        el = elements(route_box(route), ['building', 'highway'], 'nw')
        el['elements'] = [e for e in el['elements'] if e['type'] == 'way' or e['tags'].get('highway') in TURNS]
        json.dump(el, open(D + '/roadside.json', 'w'))
    el = json.load(open(D + '/roadside.json'))['elements']
    return [({'@id': str(e['id']), **e.get('tags', {})}, [(g['lat'], g['lon']) for g in e['geometry']]) for e in el if e['type'] == 'way' and e.get('geometry')] + [
        (e['tags'], [(e['lat'], e['lon'])]) for e in el if e['type'] == 'node' and e.get('tags', {}).get('highway') in TURNS]


def game_parts():
    """Every part's road [(x, z)] from src/physics/real/*.ts, by name."""
    out = {}
    for f in os.listdir(REAL):
        if not f.endswith('.ts'): continue
        src = open(os.path.join(REAL, f)).read()
        for m in re.finditer(r"name: '([^']+)',\s*road: \[(.*?)\n    \],", src, re.S):
            out[m.group(1)] = [(float(a), float(b)) for a, b in re.findall(r'\[(-?[\d.]+), (-?[\d.]+)', m.group(2))]
    return out


def similarity(src, dst):
    """The rotation, scale and shift (a, b, tx, ty) taking 2D points src onto dst: x' = a x - b y + tx, y' = b x + a y + ty."""
    n = len(src); sx = sum(p[0] for p in src) / n; sy = sum(p[1] for p in src) / n
    dx = sum(p[0] for p in dst) / n; dy = sum(p[1] for p in dst) / n
    sxx = sum((p[0] - sx) ** 2 + (p[1] - sy) ** 2 for p in src)
    a = sum((p[0] - sx) * (q[0] - dx) + (p[1] - sy) * (q[1] - dy) for p, q in zip(src, dst)) / sxx
    b = sum((p[0] - sx) * (q[1] - dy) - (p[1] - sy) * (q[0] - dx) for p, q in zip(src, dst)) / sxx
    return a, b, dx - a * sx + b * sy, dy - b * sx - a * sy


def densify(pts, step):
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) // step))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return out


class Near:
    """Nearest of a set of points (a densified line) by a grid search in growing rings."""
    C = 20

    def __init__(self, pts):
        self.pts = pts; self.g = {}
        for i, (x, z) in enumerate(pts): self.g.setdefault((int(x // self.C), int(z // self.C)), []).append(i)

    def __call__(self, x, z, limit=1e9):
        cx, cz = int(x // self.C), int(z // self.C); best, bi = 1e18, -1
        for r in range(0, int(limit // self.C) + 3):
            for i in range(cx - r, cx + r + 1):
                for j in range(cz - r, cz + r + 1):
                    if max(abs(i - cx), abs(j - cz)) != r: continue
                    for k in self.g.get((i, j), ()):
                        d = (self.pts[k][0] - x) ** 2 + (self.pts[k][1] - z) ** 2
                        if d < best: best, bi = d, k
            if bi >= 0 and math.sqrt(best) <= r * self.C: break
        return math.sqrt(best), bi


def hull(pts):
    pts = sorted(set(pts))
    if len(pts) < 3: return pts
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cross(up[-2], up[-1], p) <= 0: up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def seg_dist(p, a, b):
    vx, vz = b[0] - a[0], b[1] - a[1]; L2 = vx * vx + vz * vz or 1e-9
    t = max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / L2))
    return math.hypot(a[0] + vx * t - p[0], a[1] + vz * t - p[1])


def simplify(pts, tol):
    """Douglas-Peucker."""
    if len(pts) < 3: return pts
    d, k = max((seg_dist(p, pts[0], pts[-1]), i) for i, p in enumerate(pts[1:-1], 1))
    return simplify(pts[:k + 1], tol)[:-1] + simplify(pts[k:], tol) if d > tol else [pts[0], pts[-1]]


# A road's class: at a junction the higher one runs through (stage.ts).
RANK = {'trunk': 6, 'primary': 5, 'secondary': 4, 'tertiary': 3, 'unclassified': 2, 'residential': 2, 'road': 2, 'service': 1, 'track': 0}


def chain_ways(lines):
    """The map's ways joined end to end where one carries straight on from another at a shared node: the same ref (or,
    without one, the same type) and surface, turning less than about 45°; the straightest pair first. A main road split
    into several ways in the map is one road. lines: [(tags, kind, pts)] in the part's frame -> the same, chained."""
    lines = [[t, kind, list(pts)] for t, kind, pts in lines]
    key = lambda n: (lines[n][0].get('ref') or lines[n][1], surface_letter(lines[n][0], lines[n][1]))
    def unit(a, b): L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1; return ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
    while True:
        ends = {}
        for n, (_, _, pts) in enumerate(lines):
            if pts and len(pts) >= 2 and pts[0] != pts[-1]:
                for e in (0, -1): ends.setdefault((round(pts[e][0], 2), round(pts[e][1], 2)), []).append((n, e))
        best = None
        for here in ends.values():
            for i, (a, ea) in enumerate(here):
                for b, eb in here[i + 1:]:
                    if a == b or key(a) != key(b): continue
                    pa, pb = lines[a][2], lines[b][2]
                    ua = unit(pa[1], pa[0]) if ea == 0 else unit(pa[-2], pa[-1])  # arriving along a
                    ub = unit(pb[0], pb[1]) if eb == 0 else unit(pb[-1], pb[-2])  # leaving along b
                    c = ua[0] * ub[0] + ua[1] * ub[1]
                    if c > 0.7 and (best is None or c > best[0]): best = (c, a, ea, b, eb)
        if not best: return [tuple(l) for l in lines if l[2]]
        _, a, ea, b, eb = best
        pa = lines[a][2] if ea == -1 else lines[a][2][::-1]
        pb = lines[b][2] if eb == 0 else lines[b][2][::-1]
        lines[a][2] = pa + pb[1:]; lines[b][2] = []


def clip_ways(lines, dist, far):
    """Each line's pieces within `far` m of the stage (dist(x, z) -> m), at least 8 m long, simplified to 0.3 m."""
    out = []
    for t, kind, pts in lines:
        d = densify(pts, 4); keep = [dist(x, z) <= far for x, z in d]; k = 0
        while k < len(d):
            if not keep[k]: k += 1; continue
            j = k
            while j + 1 < len(d) and keep[j + 1]: j += 1
            piece = d[k:j + 1]
            if sum(math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(piece, piece[1:])) >= 8: out.append((t, kind, simplify(piece, 0.3)))
            k = j + 1
    return out


# Self-check: a main road split in two ways is one road through the junction, the track joining it stays its own; the
# part beyond reach is cut off.
_c = chain_ways([({'ref': 'S 1'}, 'tertiary', [(0, 0), (0, 100)]), ({'ref': 'S 1'}, 'tertiary', [(0, 200), (0, 100)]), ({}, 'track', [(0, 100), (100, 100)])])
assert len(_c) == 2 and _c[0][2] == [(0, 0), (0, 100), (0, 200)] and _c[1][1] == 'track', _c
_k = clip_ways(_c, lambda x, z: abs(z - 100) + abs(x), 60)
assert len(_k) == 2 and abs(_k[0][2][0][1] - 40) < 4 and abs(_k[0][2][-1][1] - 160) < 4 and abs(_k[1][2][-1][0] - 60) < 4, _k


def rectangle(pts):
    """The smallest rectangle around a footprint: centre x, z, the long side's direction (rad), half length, half depth."""
    h = hull(pts); best = None
    for a, b in zip(h, h[1:] + h[:1]):
        t = math.atan2(b[1] - a[1], b[0] - a[0]); c, s = math.cos(t), math.sin(t)
        u = [p[0] * c + p[1] * s for p in h]; v = [-p[0] * s + p[1] * c for p in h]
        area = (max(u) - min(u)) * (max(v) - min(v))
        if best is None or area < best[0]: best = (area, t, (max(u) + min(u)) / 2, (max(v) + min(v)) / 2, (max(u) - min(u)) / 2, (max(v) - min(v)) / 2)
    _, t, mu, mv, hu, hv = best
    if hv > hu: t, hu, hv = t + math.pi / 2, hv, hu
    c, s = math.cos(best[1]), math.sin(best[1])
    return mu * c - mv * s, mu * s + mv * c, t, hu, hv


def fit_parts(name, parts_by_name):
    """Each part of a stage with the map in its frame: a dict with the part's name and road, G (lat, lon) -> (x, z),
    A the same without the local correction, back (x, z) -> (lat, lon), the road and the whole route in the frame as Near sets, the route, the fit's error, and
    `report`, which prints it."""
    D = os.path.join(HERE, name); cfg = json.load(open(D + '/config.json')); route = json.load(open(D + '/route.json'))
    # The pipeline's frame (pipeline.py): metres east and north of the anchors' or bounding box's mean.
    # (The fit below also scales, so the route's own middle does as well where the config has neither.)
    if 'anchors' in cfg: lats = [a[2] for a in cfg['anchors']]; lons = [a[3] for a in cfg['anchors']]
    elif 'bbox' in cfg: lons, lats = cfg['bbox'][0::2], cfg['bbox'][1::2]
    else: lats = [p['lat'] for p in route]; lons = [p['lon'] for p in route]
    LAT0, LON0 = sum(lats) / len(lats), sum(lons) / len(lons)
    KX = 111320 * math.cos(math.radians(LAT0)); KY = 110540
    m = lambda ll: ((ll[1] - LON0) * KX, (ll[0] - LAT0) * KY)
    P = [m((p['lat'], p['lon'])) for p in route]; S = [0.0]
    for a, b in zip(P, P[1:]): S.append(S[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    def at(d):
        i = 0
        while i < len(S) - 2 and S[i + 1] < d: i += 1
        t = min(1, max(0, (d - S[i]) / ((S[i + 1] - S[i]) or 1))); return (P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t)
    whole = Near(densify(P, 2))
    for pn, a, b in cfg['parts']:
        if pn not in parts_by_name: print(name, pn, 'not in src/physics/real', file=sys.stderr); continue
        road = parts_by_name[pn]
        # Fit the route onto the part's road: first by distance along it from `a`, then twice more by nearest points.
        # The points are 20 m apart along the route (a little less on the smoothed road), but closer round a corner at a
        # junction (an arc of points under 8 m apart): there, and on the step to and from it, their own spacing counts.
        # The game's x is west, so the route's east is flipped first.
        seg = [math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(road, road[1:])]
        arc = [any(0 <= j < len(seg) and seg[j] < 8 for j in (k - 1, k)) for k in range(len(road))]
        along = [0.0]
        for k, d in enumerate(seg): along.append(along[-1] + (d if arc[k] or arc[k + 1] else 20))
        src = [at(a + d) for d in along]
        flip = [(-e, n) for e, n in src]
        apply = lambda T, p: (T[0] * -p[0] - T[1] * p[1] + T[2], T[1] * -p[0] + T[0] * p[1] + T[3])
        T = similarity(flip, road)
        roadN = Near(densify(road, 2))
        for _ in range(2): T = similarity(flip, [roadN.pts[roadN(*apply(T, p))[1]] for p in src])
        err = max(roadN(*apply(T, p))[0] for p in src)  # before the local correction below
        scale = math.hypot(T[0], T[1])
        # Locally the game's road strays from the fitted route, most where the pipeline rounded a corner at a junction:
        # each route point's offset to the road, smoothed over 40 m, moves what lies beside it the same way.
        fitted = [apply(T, p) for p in whole.pts]
        raw = []
        for x, z in fitted:
            d, k = roadN(x, z, 40)
            raw.append((roadN.pts[k][0] - x, roadN.pts[k][1] - z) if d < 40 else (0, 0))
        res = [(sum(r[0] for r in raw[max(0, i - 10):i + 11]) / len(raw[max(0, i - 10):i + 11]), sum(r[1] for r in raw[max(0, i - 10):i + 11]) / len(raw[max(0, i - 10):i + 11])) for i in range(len(raw))]
        fittedN = Near(fitted)
        def G(ll, T=T, res=res, fittedN=fittedN):
            p = apply(T, m(ll)); d, k = fittedN(*p, 300)
            return (p[0] + res[k][0], p[1] + res[k][1]) if d < 300 else p
        # The whole route in this part's frame, so houses keep off the stage where it runs before or after the part.
        stageN = Near([(x + r[0], z + r[1]) for (x, z), r in zip(fitted, res)])
        def back(x, z, T=T, res=res, stageN=stageN):
            d, k = stageN(x, z, 300)
            if d < 300: x, z = x - res[k][0], z - res[k][1]
            u, v, q = x - T[2], z - T[3], T[0] ** 2 + T[1] ** 2
            e, n = -(T[0] * u + T[1] * v) / q, (-T[1] * u + T[0] * v) / q
            return LAT0 + n / KY, LON0 + e / KX
        def report(what, name=name, pn=pn, G=G, roadN=roadN, err=err, scale=scale, src=src):
            after = max(roadN(*G((LAT0 + q[1] / KY, LON0 + q[0] / KX)), 40)[0] for q in src)
            print(name, pn, f'fit {err:.1f} m, {after:.1f} m locally, scale {scale:.4f}', what, file=sys.stderr)
        yield dict(pn=pn, road=road, route_s=S, sample_s=[a + d for d in along], G=G, A=lambda ll, T=T: apply(T, m(ll)), back=back, roadN=roadN, stageN=stageN, route=route, report=report)


def near_box(road):
    """Whether any of some points lies in the box ROAD_FAR m around the road."""
    xs = [p[0] for p in road]; zs = [p[1] for p in road]
    box = (min(xs) - ROAD_FAR, min(zs) - ROAD_FAR, max(xs) + ROAD_FAR, max(zs) + ROAD_FAR)
    return lambda g: any(box[0] <= x <= box[2] and box[1] <= z <= box[3] for x, z in g)


def in_one_piece(g, f):
    """A footprint's corners in a part's frame, moved as its middle is: G moves each corner with the road beside it, which
    stretches a building where the road strays from the map's, at a junction or a part's end."""
    mid = [sum(p[k] for p in g[:-1]) / (len(g) - 1) for k in (0, 1)]
    (x, z), (x0, z0) = f['G'](mid), f['A'](mid)
    return [(a + x - x0, b + z - z0) for a, b in map(f['A'], g[:-1])]


def buildings(ways, f):
    """The buildings drawn beside a part (fit_parts), in the order roadside.ts and houseIds.ts have them: the rectangle and
    kind of each, its tags and its footprint."""
    G, roadN, stageN, inbox = f['G'], f['roadN'], f['stageN'], near_box(f['road'])
    for t, g in ways:
        if 'building' not in t or len(g) < 4 or t.get('building') in ('roof', 'construction', 'ruins'): continue
        # shortcut: those from the map keep the corners G gives them until all are made anew with the map data at hand.
        pts = in_one_piece(g, f) if int(t['@id']) >= 9e11 else [G(ll) for ll in g[:-1]]
        if not inbox(pts): continue
        cx, cz, d, hl, hd = rectangle(pts)
        if hl < 1.2 or hd < 1 or roadN(cx, cz, FAR)[0] > FAR: continue
        # The walls at least WALL m from the centre of the game's road and of the map's.
        # The walls drawn, that is: the rectangle, which sticks out past an L-shaped footprint.
        c, sn = math.cos(d), math.sin(d)
        box4 = [(cx + u * hl * c - v * hd * sn, cz + u * hl * sn + v * hd * c) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        rim = densify(box4 + box4[:1], 2)
        if min(min(roadN(x, z, 20)[0], stageN(x, z, 20)[0]) for x, z in rim) < WALL: continue  # off the map's edge, or in the road where the game's road strays from the map's
        area = 4 * hl * hd; bt = t.get('building')
        kind = 2 if area < 28 else 1 if bt in ('barn', 'farm_auxiliary', 'cowshed', 'stable', 'industrial', 'warehouse', 'shed', 'garage', 'garages') or area > 260 or hl > 2.3 * hd else 0
        if kind == 1 and area < 40: kind = 2
        yield (cx, cz, d, hl, hd, kind), t, g


def stage(name, parts_by_name):
    route = json.load(open(os.path.join(HERE, name, 'route.json')))
    ways = osm(name, route)
    out = {}
    for f in fit_parts(name, parts_by_name):
        pn, road, G, roadN, stageN = f['pn'], f['road'], f['G'], f['roadN'], f['stageN']
        inbox = near_box(road)

        houses = [h for h, _, _ in buildings(ways, f)]

        # Turning places: those on the part's road, moved onto its nearest point. A part's road ends at its joint
        # with the next, so one in the overlap is in both parts (fullStage keeps one).
        turns = []
        for t, g in ways:
            if t.get('highway') not in TURNS: continue
            d, k = roadN(*G(g[0]), 20)
            if d < 8: turns.append(roadN.pts[k])
        near = [(t, t.get('highway', '').replace('_link', ''), [G(ll) for ll in g]) for t, g in ways if t.get('highway', '').replace('_link', '') in WIDTH and t.get('area') != 'yes' and len(g) >= 2]
        # The map's roads around the part, whole: chained on through junctions, cut ROAD_FAR m from its road. A paved
        # one as wide as the laser scan measures it where it is nearest the stage, as a crossing road's.
        ways_out = []
        for t, kind, pts in clip_ways(chain_ways([w for w in near if inbox(w[2])]), lambda x, z: roadN(x, z, ROAD_FAR)[0], ROAD_FAR):
            w, a = WIDTH[kind], surface_letter(t, kind)
            close = clip_ways([(t, kind, pts)], lambda x, z: roadN(x, z, 100)[0], 100)
            if a == 'a' and close:
                lw = paved_width(max(close, key=lambda c: len(c[2]))[2], f['back'])
                if lw is not None: w = max(w, lw + WIDER)
            ways_out.append((pts, w, a, RANK[kind]))
        f['report'](f'{len(houses)} houses {len(turns)} turns {len(ways_out)} ways, paved {" ".join(f"{w}" for _, w, a, _ in ways_out if a == "a") or "-"}')
        out[pn] = (houses, turns, ways_out)
    return out


def num(v): return ('%.1f' % v).rstrip('0').rstrip('.').replace('-0', '0') if abs(v) >= 0.05 else '0'


if __name__ == '__main__':
    parts = game_parts(); all_ = {}
    for n in sys.argv[1:] or STAGES: all_.update(stage(n, parts))
    print('''/**
 * The houses beside the stages and the roads on the map around them, in each part's frame.
 * Generated by tools/stages/roadside.py.
 * houses: x, z, yaw, half length, half depth, kind (0 house, 1 barn, 2 shed): six numbers per building.
 * turns: x, z of each turning place on the road, where it widens into a round pad (stage.ts, TURN_R).
 * ways: the map's roads around the part, whole, out to 300 m from it, including those it runs on: width (m), surface
 * (a asphalt, g gravel), rank (the road's class: the higher runs through a junction) and x, z, ... along it.
 *
 * Map data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
 *
 * The buildings from tools/stages/<stage>/houses.json are from Microsoft's Global ML Building Footprints, CDLA
 * Permissive 2.0 (https://cdla.dev/permissive-2-0/).
 */

export const ROADSIDE: Record<string, { houses: number[]; turns?: number[]; ways: { width: number; surface: string; rank: number; points: number[] }[] }> = {''')
    for pn, (houses, turns, ways) in all_.items():
        print(f"  '{pn}': {{")
        # yaw as in Prop: the long side along local x, turned by yaw about +y, i.e. x -> (cos yaw, -sin yaw).
        print('    houses: [' + ', '.join(f'{num(x)}, {num(z)}, {math.atan2(-math.sin(d), math.cos(d)):.3f}, {num(hl)}, {num(hd)}, {k}' for x, z, d, hl, hd, k in houses) + '],')
        if turns: print('    turns: [' + ', '.join(f'{num(x)}, {num(z)}' for x, z in turns) + '],')
        print('    ways: [')
        for pts, w, a, r in ways: print(f"      {{ width: {num(w)}, surface: '{a}', rank: {r}, points: [" + ', '.join(f'{num(x)}, {num(z)}' for x, z in pts) + '] },')
        print('    ],')
        print('  },')
    print('};')
