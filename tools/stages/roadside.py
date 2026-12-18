"""The houses beside the stages and the roads that carry on from their crossing roads, from OpenStreetMap
-> src/physics/real/roadside.ts.
Usage, from the repo root: python3 -I tools/stages/roadside.py [stages...] > src/physics/real/roadside.ts  (all if none given)

The map data is read from the geodata folder ($RALLY_GEO, ~/Documents/rally/geo by default): <stage>/map.osm from the
pipeline's 'osm' step, or else <stage>/roadside.json (or tile_*.osm from the OSM API), taken from the extract of
Sweden (osm.py) once and kept there. Each part's objects are placed in the part's own frame by fitting route.json onto
the part's road in src/physics/real/*.ts, so they line up with the road the game drives even where the pipeline's
origin differs.

- houses: each building's footprint as its smallest rectangle: centre, yaw, half length and depth, and a kind.
- roads: where a crossing road (a spur) ends, the road on the map it is part of, on out to ROAD_FAR m from the stage,
  straight on through junctions but not into driveways. Only drawn: they lie beyond the corridor's wall.
- turns: the turning places (highway=turning_circle or turning_loop) on the part's road, moved onto its centre line;
  the game widens the road into a round gravel pad there.
- behind, behindWidth, behindSurface: the map road the part starts on, from its start back BEHIND m, straight on through
  junctions, with its width and surface as a spur's; none where the map's road ends at the start. The game draws it as a
  crossing road closed behind the start, so a stage doesn't start at a dead end where the road goes on.
- spurWidths, spurSurfaces: each crossing road's width and surface ('a' asphalt, 'g' gravel) from the map road it
  follows: the surface by widths.py's rules, the width its type's there, or for a paved road wider as the laser
  scan measures it (a 13 m main road with its wide shoulders is drawn as one). Reads the scan as lidar.py does (its login for blocks
  not kept yet).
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


def spur_width(sp, back):
    """The flat top's width (m) of the road a spur follows, the median over cross-sections every 5 m from 20 m out to its
    end, or None where fewer than 5 find a road or it lies level with the ground beside it."""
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
TURNS = ('turning_circle', 'turning_loop')
# The road behind the start reaches this far back (m); a stub shorter than BEHIND_MIN is left out.
BEHIND = 200
BEHIND_MIN = 30
HIGHWAYS = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'road', 'track'}


def parse_osm(files):
    """[(tags, [(lat, lon)...])] of the ways in OSM XML files, and of the turning places as single points."""
    nodes, ways, turns = {}, {}, {}
    for f in files:
        root = ET.parse(f).getroot()
        for n in root.iter('node'):
            nodes.setdefault(n.get('id'), (float(n.get('lat')), float(n.get('lon'))))
            t = {x.get('k'): x.get('v') for x in n.iter('tag')}
            if t.get('highway') in TURNS: turns.setdefault(n.get('id'), (t, [nodes[n.get('id')]]))
        for w in root.iter('way'): ways.setdefault(w.get('id'), w)
    return [({x.get('k'): x.get('v') for x in w.iter('tag')}, [nodes[r.get('ref')] for r in w.iter('nd') if r.get('ref') in nodes]) for w in ways.values()] + list(turns.values())


def osm(name, route):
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
    return [(e.get('tags', {}), [(g['lat'], g['lon']) for g in e['geometry']]) for e in el if e['type'] == 'way' and e.get('geometry')] + [
        (e['tags'], [(e['lat'], e['lon'])]) for e in el if e['type'] == 'node' and e.get('tags', {}).get('highway') in TURNS]


def game_parts():
    """Every part's road [(x, z)] and spurs [[(x, z)...]] from src/physics/real/*.ts, by name."""
    out = {}
    for f in os.listdir(REAL):
        if not f.endswith('.ts'): continue
        src = open(os.path.join(REAL, f)).read()
        for m in re.finditer(r"name: '([^']+)',\s*road: \[(.*?)\n    \],\s*spurs: \[(.*?)\n    \]", src, re.S):
            road = [(float(a), float(b)) for a, b in re.findall(r'\[(-?[\d.]+), (-?[\d.]+)', m.group(2))]
            spurs = [[(float(a), float(b)) for a, b in re.findall(r'x: (-?[\d.]+), z: (-?[\d.]+)', line)] for line in m.group(3).split('\n') if 'x:' in line]
            out[m.group(1)] = (road, spurs)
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


def fade(run, dx, dz, over):
    """The line moved by (dx, dz) at its first point, less and less along it, not at all from `over` m on."""
    out, L = [], 0
    for i, p in enumerate(run):
        if i: L += math.hypot(p[0] - run[i - 1][0], p[1] - run[i - 1][1])
        f = max(0, 1 - L / over); out.append((p[0] + dx * f, p[1] + dz * f))
    return out


def behind_road(road, ways):
    """The map road behind road[0], going on from road's first step backwards: [(x, z)...] from road[0] back BEHIND m,
    straight on where its way ends at a junction, with the first way's tags and kind; or None. ways: [(tags, kind, pts)]
    in the part's frame."""
    s0 = road[0]; hx, hz = road[1][0] - s0[0], road[1][1] - s0[1]; L = math.hypot(hx, hz) or 1
    back = (-hx / L, -hz / L)
    unit = lambda a, b: ((b[0] - a[0]) / (math.hypot(b[0] - a[0], b[1] - a[1]) or 1), (b[1] - a[1]) / (math.hypot(b[0] - a[0], b[1] - a[1]) or 1))
    lines = [(t, kind, densify(pts, 2)) for t, kind, pts in ways]
    best = None
    for n, (t, kind, d) in enumerate(lines):
        for i in range(len(d) - 1):
            dist = math.hypot(d[i][0] - s0[0], d[i][1] - s0[1])
            if dist > 10 or (best and dist >= best[0]): continue
            u = unit(d[i], d[i + 1]); c = u[0] * back[0] + u[1] * back[1]
            if abs(c) >= 0.7: best = (dist, n, i, c > 0)
    if not best: return None
    _, n, i, ahead = best
    t, kind, d = lines[n]
    run = d[i:] if ahead else d[i::-1]
    used = {n}
    def length(r): return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(r, r[1:]))
    while length(run) < BEHIND and len(run) >= 2:
        # Straight on: the way from the end that leaves it most nearly the way the road arrives, if near enough.
        u = unit(run[-2], run[-1]); nxt = None
        for m, (_, _, e) in enumerate(lines):
            if m in used: continue
            for line in (e, e[::-1]):
                if math.hypot(line[0][0] - run[-1][0], line[0][1] - run[-1][1]) > 1 or len(line) < 2: continue
                v = unit(line[0], line[min(3, len(line) - 1)]); c = u[0] * v[0] + u[1] * v[1]
                if c > 0.7 and (nxt is None or c > nxt[0]): nxt = (c, m, line)
        if not nxt: break
        used.add(nxt[1]); run += nxt[2][1:]
    out, walked = [run[0]], 0.0
    for a, b in zip(run, run[1:]):
        step = math.hypot(b[0] - a[0], b[1] - a[1])
        if walked + step >= BEHIND:
            f = (BEHIND - walked) / (step or 1); out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)); walked = BEHIND; break
        out.append(b); walked += step
    if walked < BEHIND_MIN: return None
    # From the game's start exactly, onto the map over 40 m, as a road carrying on from a spur's end.
    return simplify(fade(out, s0[0] - out[0][0], s0[1] - out[0][1], 40), 0.6), t, kind


# Self-check: a stage starting partway along a road goes back along it and straight on at the junction, not round the
# corner; one starting where its road begins has nothing behind.
_ways = [({}, 'track', [(0, -50), (0, 10)]), ({}, 'track', [(0, -50), (1, -300)]), ({}, 'track', [(0, -50), (-100, -50)])]
_b = behind_road([(0, 0), (0, 20)], _ways)
assert _b and abs(_b[0][-1][1] + 200) < 1 and abs(_b[0][-1][0]) < 2, _b
assert behind_road([(0, 0), (0, 20)], [({}, 'track', [(0, 0), (0, 30)])]) is None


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
    """Each part of a stage with the map in its frame: a dict with the part's name, road and spurs, G (lat, lon) -> (x, z),
    back (x, z) -> (lat, lon), the road and the whole route in the frame as Near sets, the route, the fit's error, and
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
        road, spurs = parts_by_name[pn]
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
        yield dict(pn=pn, road=road, spurs=spurs, G=G, back=back, roadN=roadN, stageN=stageN, route=route, report=report)


def stage(name, parts_by_name):
    route = json.load(open(os.path.join(HERE, name, 'route.json')))
    ways = osm(name, route)
    out = {}
    for f in fit_parts(name, parts_by_name):
        pn, road, spurs, G, roadN, stageN = f['pn'], f['road'], f['spurs'], f['G'], f['roadN'], f['stageN']
        xs = [p[0] for p in road]; zs = [p[1] for p in road]
        box = (min(xs) - ROAD_FAR, min(zs) - ROAD_FAR, max(xs) + ROAD_FAR, max(zs) + ROAD_FAR)
        inbox = lambda g: any(box[0] <= x <= box[2] and box[1] <= z <= box[3] for x, z in g)

        houses = []
        for t, g in ways:
            if 'building' not in t or len(g) < 4 or t.get('building') in ('roof', 'construction', 'ruins'): continue
            pts = [G(ll) for ll in g[:-1]]
            if not inbox(pts): continue
            cx, cz, d, hl, hd = rectangle(pts)
            if hl < 1.2 or hd < 1 or roadN(cx, cz, FAR)[0] > FAR: continue
            # The walls at least 6.5 m from the centre of the game's road and of the map's: off the road and its verge.
            # The walls drawn, that is: the rectangle, which sticks out past an L-shaped footprint.
            c, sn = math.cos(d), math.sin(d)
            box4 = [(cx + u * hl * c - v * hd * sn, cz + u * hl * sn + v * hd * c) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            rim = densify(box4 + box4[:1], 2)
            if min(min(roadN(x, z, 20)[0], stageN(x, z, 20)[0]) for x, z in rim) < 6.5: continue  # off the map's edge, or in the road where the game's road strays from the map's
            area = 4 * hl * hd; bt = t.get('building')
            kind = 2 if area < 28 else 1 if bt in ('barn', 'farm_auxiliary', 'cowshed', 'stable', 'industrial', 'warehouse', 'shed', 'garage', 'garages') or area > 260 or hl > 2.3 * hd else 0
            if kind == 1 and area < 40: kind = 2
            houses.append((cx, cz, d, hl, hd, kind))

        # Roads: the map's roads in pieces at least 10 m from the stage and 3 m from its spurs, out to ROAD_FAR. A piece
        # whose next point is at a spur's end carries that spur on: it starts there, fading back onto the map over 40 m.
        # A piece carries on one already taken where it goes straight on from its end, unless it is a driveway.
        spurN = Near([q for sp in spurs for q in densify(sp, 2)]) if spurs else None
        ends = [sp[-1] for sp in spurs]
        pieces = []
        for t, g in ways:
            if t.get('highway') not in HIGHWAYS and t.get('highway') != 'service' or t.get('area') == 'yes' or len(g) < 2: continue
            pts = [G(ll) for ll in g]
            if not inbox(pts): continue
            pts = densify(pts, 4)
            free = [roadN(x, z, ROAD_FAR)[0] <= ROAD_FAR and stageN(x, z, 20)[0] >= 10 and (spurN is None or spurN(x, z, 10)[0] >= 3) for x, z in pts]
            k = 0
            while k < len(pts):
                if not free[k]: k += 1; continue
                j = k
                while j + 1 < len(pts) and free[j + 1]: j += 1
                pieces.append((pts[k:j + 1], pts[k - 1] if k else None, pts[j + 1] if j + 1 < len(pts) else None, t.get('highway') in HIGHWAYS))
                k = j + 1
        roads, tips = [], []  # tips: (point, outward direction) at the free ends of the roads taken
        def at_spur_end(q):
            if q is None or spurN is None or spurN(*q, 10)[0] >= 3: return None
            e = min(ends, key=lambda e: math.hypot(e[0] - q[0], e[1] - q[1]))
            return e if math.hypot(e[0] - q[0], e[1] - q[1]) < 12 else None
        def heading(a, b): L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1; return ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
        def straight_on(p, inward):
            return any(math.hypot(tp[0] - p[0], tp[1] - p[1]) < 1 and inward[0] * td[0] + inward[1] * td[1] > 0.7 for tp, td in tips)
        taken = True
        while taken:
            taken = False
            for piece in list(pieces):
                run, pre, post, through = piece
                start = next(((end, q, e) for end, q in ((0, pre), (1, post)) if (e := at_spur_end(q))), None)
                if start:
                    end, q, e = start
                    run = fade(([q] + run) if end == 0 else (run + [q])[::-1], e[0] - q[0], e[1] - q[1], 40)
                elif not through or len(run) < 2: continue
                elif straight_on(run[0], heading(run[0], run[1])): pass
                elif straight_on(run[-1], heading(run[-1], run[-2])): run = run[::-1]
                else: continue
                pieces.remove(piece); taken = True
                tips.append((run[-1], heading(run[-2], run[-1])))
                if sum(math.hypot(b2[0] - a2[0], b2[1] - a2[1]) for a2, b2 in zip(run, run[1:])) >= 8: roads.append(simplify(run, 0.6))
        # Turning places: those on the part's road, moved onto its nearest point. A part's road ends at its joint
        # with the next, so one in the overlap is in both parts (fullStage keeps one).
        turns = []
        for t, g in ways:
            if t.get('highway') not in TURNS: continue
            d, k = roadN(*G(g[0]), 20)
            if d < 8: turns.append(roadN.pts[k])
        # Each spur's road on the map: the one that runs nearest along it, past the stage's own road at its start.
        kinds, mapped = [], []
        if spurs:
            for t, g in ways:
                kind = t.get('highway', '').replace('_link', '')
                if kind not in WIDTH or len(g) < 2: continue
                pts = [G(ll) for ll in g]
                if inbox(pts): mapped.append((t, kind, pts, (min(p[0] for p in pts), min(p[1] for p in pts), max(p[0] for p in pts), max(p[1] for p in pts)), []))
        for sp in spurs:
            probe = [q for q in densify(sp, 5) if math.hypot(q[0] - sp[0][0], q[1] - sp[0][1]) >= 20]
            best = (10.0, (5, 'g'))  # within the fit's error, which can reach some metres out where it is worst
            x0, z0 = sp[0]
            for t, kind, pts, (bx0, bz0, bx1, bz1), cache in mapped:
                if not (bx0 - 100 <= x0 <= bx1 + 100 and bz0 - 100 <= z0 <= bz1 + 100): continue
                if not cache: cache.append(Near(densify(pts, 2)))
                line = cache[0]
                # The median, so a stretch where the map has moved the road since the spur was cut doesn't count.
                d = sorted(min(line(x, z, 20)[0], 99) for x, z in probe)[len(probe) // 2]
                if d < best[0]: best = (d, (WIDTH[kind], surface_letter(t, kind)))
            # Only a paved road: a forest track often lies level with the forest floor, where no edge shows in the scan.
            if best[0] < 10 and best[1][1] == 'a':
                w = spur_width(sp, f['back'])
                if w is not None: best = (best[0], (max(best[1][0], w + WIDER), best[1][1]))
            kinds.append(best[1])
        near = [(t, t.get('highway', '').replace('_link', ''), [G(ll) for ll in g]) for t, g in ways if t.get('highway', '').replace('_link', '') in WIDTH and t.get('area') != 'yes' and len(g) >= 2]
        found = behind_road(road, [w for w in near if any(math.hypot(x - road[0][0], z - road[0][1]) < BEHIND + 100 for x, z in w[2])])
        behind = None
        if found:
            pts, t, kind = found
            w, a = WIDTH[kind], surface_letter(t, kind)
            if a == 'a':
                lw = spur_width(pts, f['back'])
                if lw is not None: w = max(w, lw + WIDER)
            behind = (pts, w, a)
        f['report'](f'{len(houses)} houses {len(roads)} roads {len(turns)} turns, spurs {" ".join(f"{w}{a}" for w, a in kinds)}, behind {f"{behind[1]}{behind[2]}" if behind else "-"}')
        out[pn] = (houses, roads, turns, kinds, behind)
    return out


def num(v): return ('%.1f' % v).rstrip('0').rstrip('.').replace('-0', '0') if abs(v) >= 0.05 else '0'


if __name__ == '__main__':
    parts = game_parts(); all_ = {}
    for n in sys.argv[1:] or STAGES: all_.update(stage(n, parts))
    print('''/**
 * The houses beside the stages and the roads that carry on from their crossing roads, in each part's frame.
 * Generated by tools/stages/roadside.py.
 * houses: x, z, yaw, half length, half depth, kind (0 house, 1 barn, 2 shed): six numbers per building.
 * roads: x, z, x, z, ... from a crossing road's end outwards, per road.
 * turns: x, z of each turning place on the road, where it widens into a round pad (stage.ts, TURN_R).
 * spurWidths, spurSurfaces: each crossing road's width (m) and surface (a asphalt, g gravel), in the part's spurs' order.
 * behind, behindWidth, behindSurface: x, z, ... of the map road behind the start, from the start back, and its width and surface.
 *
 * Map data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
 */

export const ROADSIDE: Record<string, { houses: number[]; roads: number[][]; turns?: number[]; spurWidths?: number[]; spurSurfaces?: string; behind?: number[]; behindWidth?: number; behindSurface?: string }> = {''')
    for pn, (houses, roads, turns, kinds, behind) in all_.items():
        print(f"  '{pn}': {{")
        # yaw as in Prop: the long side along local x, turned by yaw about +y, i.e. x -> (cos yaw, -sin yaw).
        print('    houses: [' + ', '.join(f'{num(x)}, {num(z)}, {math.atan2(-math.sin(d), math.cos(d)):.3f}, {num(hl)}, {num(hd)}, {k}' for x, z, d, hl, hd, k in houses) + '],')
        print('    roads: [' + ', '.join('[' + ', '.join(f'{num(x)}, {num(z)}' for x, z in r) + ']' for r in roads) + '],')
        if turns: print('    turns: [' + ', '.join(f'{num(x)}, {num(z)}' for x, z in turns) + '],')
        if kinds:
            print('    spurWidths: [' + ', '.join(str(w) for w, _ in kinds) + '],')
            print(f"    spurSurfaces: '{''.join(a for _, a in kinds)}',")
        if behind:
            print('    behind: [' + ', '.join(f'{num(x)}, {num(z)}' for x, z in behind[0]) + '],')
            print(f"    behindWidth: {behind[1]},")
            print(f"    behindSurface: '{behind[2]}',")
        print('  },')
    print('};')
