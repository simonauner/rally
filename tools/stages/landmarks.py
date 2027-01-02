"""Landmarks along the stages from OpenStreetMap -> src/physics/real/landmarks.ts.
Usage: python3 -I tools/stages/landmarks.py [stages...] > src/physics/real/landmarks.ts  (all stages if none given)
Takes the OSM objects around each route from the extract of Sweden (osm.py) into <stage>/features.json in the
geodata folder (once, so the landmarks keep coming from the same data) and gives the landmarks as spans along the road,
so they land right even where the route deviates from the map."""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)  # -I leaves the script's folder out
from osm import GEO, elements, route_box
STAGES = ['varmskog', 'gardsjo', 'colins', 'bygdsiljum', 'back', 'andersvattnet', 'royalforest', 'angebackstorp', 'olme', 'kolksele', 'sarsjoliden', 'vannas', 'stensjon', 'lovhojden', 'vastervik', 'trafors', 'dremo', 'algsjotorp', 'karetorp', 'stocktorp', 'dalvik', 'nyalarsbo', 'saxronningen', 'vibberbo', 'tunkarlsbo', 'hemlinge', 'lisjo', 'staffas', 'bockhammar', 'godkarra', 'ormkarret', 'botvidstorp', 'trugsbo', 'gronlund', 'bjurerud', 'backelid', 'angebackstorp26', 'vannas_whole', 'sarsjoliden_whole', 'kolksele_whole', 'oknaby', 'klickesta', 'tybble', 'stubbetorp', 'knutsberg']
KEYS = ['natural', 'waterway', 'landuse', 'building', 'power', 'place', 'railway']

def inside(x, z, pts):
    c = False
    for (x1, z1), (x2, z2) in zip(pts, pts[1:]):
        if (z1 > z) != (z2 > z) and x < x1 + (z - z1) * (x2 - x1) / (z2 - z1): c = not c
    return c

def cross(a, b, c, d):
    """The intersection of segments ab and cd as a fraction along ab, or None."""
    r = (b[0]-a[0], b[1]-a[1]); s = (d[0]-c[0], d[1]-c[1]); den = r[0]*s[1] - r[1]*s[0]
    if abs(den) < 1e-9: return None
    t = ((c[0]-a[0])*s[1] - (c[1]-a[1])*s[0]) / den; u = ((c[0]-a[0])*r[1] - (c[1]-a[1])*r[0]) / den
    return t if 0 <= t <= 1 and 0 <= u <= 1 else None

def part_roads():
    """Each part's road as generated in src/physics/real/*.ts, by part name: [(x west, z north)...] from its start."""
    import glob, re
    out = {}
    for f in glob.glob(os.path.join(HERE, '../../src/physics/real/*.ts')):
        src = open(f).read()
        for m_ in re.finditer(r"name: '([^']+)',\s*road: \[(.*?)\n    \],", src, re.S):
            out[m_.group(1)] = [(float(x), float(z)) for x, z in re.findall(r'\[(-?[\d.]+), (-?[\d.]+), -?[\d.]+', m_.group(2))]
    return out

ROADS = part_roads()

def join_rings(ways):
    """A multipolygon's outer ways joined end to end into closed rings; pieces that never close are dropped.
    Many lakes and bogs (and since 2026 most areas in some places) have their edge split over several ways."""
    key = lambda g: (g['lat'], g['lon'])
    ways = [list(w) for w in ways]; rings = []
    while ways:
        ring = ways.pop()
        while key(ring[0]) != key(ring[-1]):
            for i, w in enumerate(ways):
                if key(w[0]) == key(ring[-1]): ring += w[1:]; break
                if key(w[-1]) == key(ring[-1]): ring += w[-2::-1]; break
            else: break
            ways.pop(i)
        if key(ring[0]) == key(ring[-1]): rings.append(ring)
    return rings

_p = lambda *ll: [{'lat': a, 'lon': b} for a, b in ll]
assert join_rings([_p((0, 0), (0, 1)), _p((1, 1), (0, 1)), _p((1, 1), (0, 0)), _p((5, 5), (6, 6))]) == [_p((1, 1), (0, 0), (0, 1), (1, 1))]

# Reviewed crossings with a continuous road surface. Model the mapped brook
# under the bank without inferring a bridge from its name. Match the crossing
# in both directions and on overlapping routes, not the whole waterway.
BANK_CROSSINGS = [
    (64.3809330, 20.7730641),  # Flakabäcken
    (63.8376654, 19.8114629),  # Trinan
    (63.8493965, 19.8029785),  # Trinan
]


def stage(name):
    D = os.path.join(HERE, name); route = json.load(open(D + '/route.json'))
    parts = json.load(open(D + '/config.json'))['parts']
    F = os.path.join(GEO, name, 'features.json')
    if not os.path.exists(F):
        os.makedirs(os.path.dirname(F), exist_ok=True)
        json.dump(elements(route_box(route), KEYS), open(F, 'w'))
    feat = json.load(open(F))['elements']
    LAT0, LON0 = route[0]['lat'], route[0]['lon']; KX = 111320 * math.cos(math.radians(LAT0)); KY = 110540
    m = lambda g: ((g['lon'] - LON0) * KX, (g['lat'] - LAT0) * KY)  # east, north
    banks = [m(dict(lat=lat, lon=lon)) for lat, lon in BANK_CROSSINGS]
    P = [m(p) for p in route]; S = [0.0]
    for a, b in zip(P, P[1:]): S.append(S[-1] + math.hypot(b[0]-a[0], b[1]-a[1]))
    # The route every 10 m with the normal pointing left in the direction of travel.
    R = []; i = 0
    for d in range(0, int(S[-1]), 10):
        while S[i+1] < d: i += 1
        t = (d - S[i]) / ((S[i+1] - S[i]) or 1); hx, hz = P[i+1][0]-P[i][0], P[i+1][1]-P[i][1]; L = math.hypot(hx, hz) or 1
        R.append((d, P[i][0] + hx*t, P[i][1] + hz*t, -hz/L, hx/L))
    def kind(t):
        if t.get('landuse') in ('farmland', 'meadow', 'grass') or t.get('natural') == 'grassland': return 'field'
        if t.get('landuse') in ('residential', 'farmyard'): return 'farm'
        if t.get('natural') == 'water': return 'lake'
        if t.get('natural') == 'wetland': return 'bog'
        if t.get('natural') in ('scrub', 'heath') or t.get('landuse') == 'clearcut': return 'clearcut'
    polys = []
    for e in feat:
        k = kind(e.get('tags', {}))
        if not k: continue
        rings = [e['geometry']] if e['type'] == 'way' and e.get('geometry') else join_rings([mm['geometry'] for mm in e.get('members', []) if mm.get('role') == 'outer' and mm.get('geometry')])
        for r in rings:
            if r[0] != r[-1]: continue
            pts = [m(g) for g in r]; xs = [p[0] for p in pts]; zs = [p[1] for p in pts]
            polys.append((k, pts, (min(xs), min(zs), max(xs), max(zs))))
    # A lake found 60 to 120 m out but not 40 m lies beyond the corridor (45 m), its water from SHORE out ('far'), past the land
    # by the road.
    OFFSETS = {'field': (20, 35), 'farm': (20, 35), 'lake': (25, 40), 'far': (60, 90, 120), 'bog': (20, 35), 'clearcut': (20, 35)}
    SHORE = 45
    hits = {}  # (kind, side) -> [s]
    for d, x, z, nx, nz in R:
        for side in (1, -1):
            for k0, pts, (x0, z0, x1, z1) in polys:
                for k in (k0, 'far') if k0 == 'lake' else (k0,):
                    if d in hits.get((k, side), [])[-1:]: continue
                    for off in OFFSETS[k]:
                        px, pz = x + nx * off * side, z + nz * off * side
                        if x0 <= px <= x1 and z0 <= pz <= z1 and inside(px, pz, pts): hits.setdefault((k, side), []).append(d); break
    # Houses near the road become farms even where OSM has no residential area (like the village in Valsfäboda).
    grid = {}
    for d, x, z, nx, nz in R: grid.setdefault((int(x // 50), int(z // 50)), []).append((d, x, z, nx, nz))
    for e in feat:
        if 'building' not in e.get('tags', {}) or not e.get('geometry'): continue
        g = e['geometry']; cx = sum(m(p)[0] for p in g) / len(g); cz = sum(m(p)[1] for p in g) / len(g)
        best = None
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for d, x, z, nx, nz in grid.get((int(cx // 50) + dx, int(cz // 50) + dz), []):
                    dist = math.hypot(cx - x, cz - z)
                    if best is None or dist < best[0]: best = (dist, d, 1 if (cx - x) * nx + (cz - z) * nz > 0 else -1)
        if best and 5 <= best[0] <= 45: hits.setdefault(('farm', best[2]), []).extend(range(best[1] - 20, best[1] + 21, 10))
    spans = []
    for (k, side), ds in hits.items():
        ds = sorted(set(ds)); cur = None
        for d in ds:
            if cur and d - cur[1] <= 30: cur[1] = d
            else:
                if cur: spans.append((k, side, *cur))
                cur = [d, d]
        if cur: spans.append((k, side, *cur))
    # A far lake only beside no lake by the road, with 30 m between them.
    lakes = [sp for sp in spans if sp[0] == 'lake']
    spans = [sp for sp in spans if sp[0] != 'far' or not any(l[1] == sp[1] and l[2] - 30 < sp[3] and sp[2] < l[3] + 30 for l in lakes)]
    spans = [sp for sp in spans if sp[3] - sp[2] >= (40 if sp[0] in ('lake', 'far') else 50)]
    spans = [('lake', side, f, t, SHORE) if k == 'far' else (k, side, f, t, None) for k, side, f, t in spans]
    # Points where the route crosses a power line, a stream or a railway, and named crests.
    # shortcut: every railway on the stages passes under the road on a bridge (checked 2026-12); tell a level crossing
    # (a shared node tagged railway=level_crossing) apart if a stage gets one.
    points = []
    for e in feat:
        t = e.get('tags', {}); g = e.get('geometry')
        k = 'power' if t.get('power') == 'line' else 'bridge' if t.get('waterway') == 'river' or (t.get('waterway') == 'stream' and t.get('name')) else 'railway' if t.get('railway') == 'rail' else None
        # A culvert carries the watercourse under a continuous embankment.
        # Its water and any surveyed barriers are imported independently.
        if k == 'bridge' and t.get('tunnel') == 'culvert': k = 'culvert'
        if k and g and e['type'] == 'way':
            L = [m(p) for p in g]
            for j in range(len(P) - 1):
                for c, dd in zip(L, L[1:]):
                    u = cross(P[j], P[j+1], c, dd)
                    if u is None: continue
                    kind_at_crossing = k
                    if k == 'bridge' and t.get('waterway') == 'stream':
                        x, z = (a + u * (b - a) for a, b in zip(P[j], P[j+1]))
                        if any(math.hypot(x - bx, z - bz) < 5 for bx, bz in banks):
                            kind_at_crossing = 'culvert'
                    points.append((kind_at_crossing, S[j] + u * (S[j+1] - S[j])))
        if t.get('place') and 'Crest' in t.get('name', '') and 'lat' in e:
            x, z = m(e); d = min(R, key=lambda r: math.hypot(r[1]-x, r[2]-z))
            if math.hypot(d[1]-x, d[2]-z) < 40: points.append(('crest', d[0]))
    # A power line with several parallel wires, or a meandering stream, gives several crossings close together.
    points.sort(key=lambda p: p[1]); merged = []
    for k, s in points:
        if not any(k == k2 and abs(s - s2) < 60 for k2, s2 in merged): merged.append((k, s))
    points = merged
    def at(d):
        i = max(0, min(len(S) - 2, next((j for j in range(len(S) - 1) if S[j+1] >= d), len(S) - 2))); t = (d - S[i]) / ((S[i+1] - S[i]) or 1)
        return P[i][0] + (P[i+1][0] - P[i][0]) * t, P[i][1] + (P[i+1][1] - P[i][1]) * t
    def along(pn, a, d):
        """Route distance d as the distance along part pn's generated road, which is resampled, smoothed and at times
        redrawn and so runs a few % shorter than the route: points like a bridge must land where the game has them."""
        road = ROADS.get(pn)
        if not road: return d - a
        (ox, oz), (x, z) = at(a), at(d); x, z = -(x - ox), z - oz  # the part's frame: x west, z north from its start
        best = (math.inf, 0.0); run = 0.0
        for (x1, z1), (x2, z2) in zip(road, road[1:]):
            L = math.hypot(x2 - x1, z2 - z1) or 1e-9; t = max(0, min(1, ((x - x1) * (x2 - x1) + (z - z1) * (z2 - z1)) / L / L))
            dd = math.hypot(x1 + (x2 - x1) * t - x, z1 + (z2 - z1) * t - z)
            if dd < best[0]: best = (dd, run + t * L)
            run += L
        return best[1]
    out = {}
    for pn, a, b in parts:
        lm = [(k, side, max(f, a) - a, min(t, b) - a, shore) for k, side, f, t, shore in spans if f < b and t > a and min(t, b) - max(f, a) >= 50]
        lm += [(k, 0, along(pn, a, s), along(pn, a, s), None) for k, s in points if a + 30 < s < b - 30]
        out[pn] = sorted(lm, key=lambda x: x[2])
        print(name, pn, [(k, sd, round(f), round(t)) for k, sd, f, t, _ in out[pn]], file=sys.stderr)
    return out

if __name__ == '__main__':
    all_ = {}
    for n in sys.argv[1:] or STAGES: all_.update(stage(n))
    print('''/**
 * Landmarks along the stages from OpenStreetMap: fields, farms, lakes, bogs, clear-cuts, power lines,
 * bridges, culverts, railways under the road and crests, as stretches along the road (m from the stage start). side 1 = left in the driving
 * direction, -1 = right, 0 = across. Generated by tools/stages/landmarks.py.
 *
 * Map data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
 */

import type { Landmark } from '../stage';

export const LANDMARKS: Record<string, Landmark[]> = {''')
    for pn, lm in all_.items():
        if not lm: continue
        print(f"  '{pn}': [")
        for k, side, f, t, shore in lm: print(f"    {{ kind: '{k}', side: {side}, from: {round(f)}, to: {round(t)}{f', shore: {shore}' if shore else ''} }},")
        print('  ],')
    print('};')
