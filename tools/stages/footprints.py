"""The buildings beside a stage that OpenStreetMap lacks, from Microsoft's Global ML Building Footprints -> <stage>/houses.json.
Usage, from the repo root: python3 -I tools/stages/footprints.py [stages...]   (all if none given), then roadside.py and
house_ids.py, which read it

Microsoft finds them in aerial photos by machine: it gives where each stands and how large it is, not what it is. Kept are
those of at least SMALLEST m² within FAR m of the road that no house from the map stands on. One whose walls would stand in
the game's road, which is wider than the real one, moves straight out from it, at most MOVE m, or is left out.

Two things in houses.json are written by hand and kept: under "leave" the ids of buildings the stage has no room for, with
the reason, where only the game shows it (in the road it adds after the finish, or in a stream), and the buildings with a
"building", which say what they are; no other is put on those.

The files, one per map tile, are kept in the geodata folder ($RALLY_GEO, which must be set). Licence:
CDLA Permissive 2.0 (https://cdla.dev/permissive-2-0/)."""
import csv, gzip, json, math, os, re, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)  # -I leaves the script's folder out
from landmarks import STAGES
from osm import GEO
from roadside import REAL, WALL, densify, fit_parts, game_parts, in_one_piece, rectangle

LINKS = 'https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv'
FAR = 100
SMALLEST = 28
MOVE = 4
WHY = "Buildings OpenStreetMap lacks, from Microsoft's Global ML Building Footprints (CDLA Permissive 2.0, https://cdla.dev/permissive-2-0/), by footprints.py. An id is the building's place, so it is the same on every stage; ids from 900000000000 on are no ways in OpenStreetMap."


def tile(lat, lon, z=9):
    """The map tile (quadkey) a place lies in."""
    n = 2 ** z; x = int((lon + 180) / 360 * n); y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return ''.join(str((x >> i & 1) + 2 * (y >> i & 1)) for i in range(z - 1, -1, -1))


def fetch(url, path):
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with urllib.request.urlopen(url, timeout=150) as r: data = r.read()
        with open(f'{path}.{os.getpid()}', 'wb') as f: f.write(data)
        os.replace(f'{path}.{os.getpid()}', path)  # whole or not at all, also with several running
    return path


def footprints(route):
    """[[(lat, lon)...]] of the buildings in the box about 400 m round the route."""
    D = os.path.join(GEO, 'footprints')
    la, lo = [p['lat'] for p in route], [p['lon'] for p in route]
    la0, la1, lo0, lo1 = min(la) - .0035, max(la) + .0035, min(lo) - .007, max(lo) + .007
    tiles = {tile(p['lat'] + a, p['lon'] + b) for p in route for a in (-.0035, .0035) for b in (-.007, .007)}
    rows = [r for r in csv.DictReader(open(fetch(LINKS, D + '/links.csv'))) if r['QuadKey'] in tiles]
    if tiles - {r['QuadKey'] for r in rows}: print('no data in tiles', *(tiles - {r['QuadKey'] for r in rows}), file=sys.stderr)
    out = []
    for r in rows:
        for line in gzip.open(fetch(r['Url'], f"{D}/{r['QuadKey']}_{r['Location']}_{r['UploadDate']}.gz"), 'rt'):
            m = re.search(r'\[\[\[(-?[\d.]+), ?(-?[\d.]+)', line)
            if m and lo0 < float(m[1]) < lo1 and la0 < float(m[2]) < la1:
                out.append([(q[1], q[0]) for q in json.loads(line)['geometry']['coordinates'][0]])
    return out


def corners(r, grow=0):
    """The corners of a rectangle (x, z, turn, half length, half depth), `grow` m wider."""
    x, z, d, hl, hd = r; c, s = math.cos(d), math.sin(d)
    return [(x + u * (hl + grow) * c - v * (hd + grow) * s, z + u * (hl + grow) * s + v * (hd + grow) * c) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def apart(a, b, gap=0):
    """Whether two rectangles stand at least `gap` m apart along one of their sides."""
    A, B = corners(a), corners(b)
    for d in (a[2], a[2] + math.pi / 2, b[2], b[2] + math.pi / 2):
        p, q = ([x * math.cos(d) + z * math.sin(d) for x, z in k] for k in (A, B))
        if max(p) + gap <= min(q) or max(q) + gap <= min(p): return True
    return False


assert apart((0, 0, 0, 2, 1), (5, 0, 0, 2, 1)) and not apart((0, 0, 0, 2, 1), (5, 0, 0, 2, 1), 2) and not apart((0, 0, 0, 2, 1), (2, 2, .8, 2, 1))


def on_map(r, f):
    """A rectangle in a part's frame back on the map, moved as a whole, as in_one_piece does."""
    x, z = r[:2]
    lat, lon = f['back'](x, z)
    # The frame's metres per 1e-4 degrees north and east, and from those the corners' degrees.
    (x0, z0), (xn, zn), (xe, ze) = f['A']((lat, lon)), f['A']((lat + 1e-4, lon)), f['A']((lat, lon + 1e-4))
    a, b, c, d = xn - x0, xe - x0, zn - z0, ze - z0
    k = (a * d - b * c) * 1e4
    return [(lat + ((p - x) * d - (q - z) * b) / k, lon + ((q - z) * a - (p - x) * c) / k) for p, q in corners(r)]


def ident(lat, lon):
    """A building's id: its place to about 5 m north and 5 m east, after all the ids in OpenStreetMap."""
    return 10 ** 12 + round((lat - 50) * 20000) * 10 ** 6 + round((lon - 5) * 10000)


def stage(name, parts, hand, leave):
    """The text of the stage's houses.json, `hand` being the rows put in by hand and `leave` the ids to leave out."""
    route = json.load(open(os.path.join(HERE, name, 'route.json')))
    src = open(os.path.join(REAL, 'roadside.ts')).read()
    kept, count = {}, dict(small=0, moved=0, road=0, way=0, twice=0)
    prints = footprints(route)
    for f in fit_parts(name, parts):
        block = src[src.index(f"  '{f['pn']}': {{"):]; block = block[:block.index('\n  },')]
        v = [float(n) for n in re.search(r'houses: \[(.*?)\]', block)[1].split(',') if n.strip()]
        ids = re.search(r"  '%s': \[(.*?)\]," % re.escape(f['pn']), open(os.path.join(REAL, 'houseIds.ts')).read())
        ids = [int(n) for n in ids[1].split(',')] if ids else []
        known = [(x, z, -yaw, hl, hd) for (x, z, yaw, hl, hd, _), i in zip(zip(*[iter(v)] * 6), ids) if i < 9e11]
        known += [rectangle(in_one_piece(h['footprint'], f)) for h in hand]
        ways = [(float(w), densify([(float(a), float(b)) for a, b in zip(*[iter(p.split(','))] * 2)], 2)) for w, p in re.findall(r'width: ([\d.]+),.*?points: \[(.*?)\]', block)]
        # (Compared with .4 m to spare: another part's fit puts the wall that much nearer.)
        def gap(r):
            """How far the nearest wall is from the middle of the stage's road, the game's or the map's."""
            rim = corners(r); return min(min(f['roadN'](x, z, 150)[0], f['stageN'](x, z, 150)[0]) for x, z in densify(rim + rim[:1], 1))
        for g in prints:
            r = rectangle(in_one_piece(g, f))
            d, k = f['roadN'](r[0], r[1], FAR + 60)
            if d > FAR + 60 or gap(r) > FAR or any(not apart(r, h) for h in known): continue
            if 4 * r[3] * r[4] < SMALLEST or r[4] < 1: count['small'] += 1; continue
            lat, lon = sum(p[0] for p in g[:-1]) / (len(g) - 1), sum(p[1] for p in g[:-1]) / (len(g) - 1)
            i = ident(lat, lon)
            if str(i) in leave: continue
            at = f['roadN'].pts[k]; moved = 0
            while gap(r) < WALL + .4 and moved < MOVE:
                u = math.hypot(r[0] - at[0], r[1] - at[1]) or 1; moved += .25
                r = (r[0] + (r[0] - at[0]) / u * .25, r[1] + (r[1] - at[1]) / u * .25, *r[2:])
            if gap(r) < WALL + .4: count['road'] += 1; continue
            # In another road on the map: its middle under the building, or its edge where it is wide.
            if any(any(not apart(r, (x, z, 0, .1, .1), w / 2 - 1) for x, z in pp) for w, pp in ways): count['way'] += 1; continue
            if any(j != i and pn == f['pn'] and not apart(r, o) for j, (pn, o, _, _) in kept.items()): count['twice'] += 1; continue
            # Once per stage, from the part where it had to move the furthest.
            if i not in kept or kept[i][3] < moved: kept[i] = (f['pn'], r, on_map(r, f), moved)
    if not kept: print(name, 'nothing to add;', count, file=sys.stderr); return None
    count['moved'] = sum(k[3] > 0 for k in kept.values())
    print(name, len(kept), 'buildings;', count, file=sys.stderr)
    rows = [json.dumps(h, ensure_ascii=False) for h in hand] + [json.dumps({'id': i, 'footprint': [[round(a, 6), round(b, 6)] for a, b in ring + ring[:1]]}) for i, (_, _, ring, _) in sorted(kept.items())]
    left = f' "leave": {json.dumps(leave)},\n' if leave else ''
    return '{\n "why": %s,\n%s "houses": [\n  %s\n ]\n}\n' % (json.dumps(WHY), left, ',\n  '.join(rows))


if __name__ == '__main__':
    parts = game_parts()
    for n in sys.argv[1:] or STAGES:
        path = os.path.join(HERE, n, 'houses.json')
        have = json.load(open(path)) if os.path.exists(path) else {'houses': []}
        hand = [h for h in have['houses'] if 'building' in h]
        text = stage(n, parts, hand, have.get('leave', {}))
        if not text: continue
        if hand: text = text.replace(json.dumps(WHY), json.dumps(have['why'], ensure_ascii=False))
        with open(path, 'w') as f: f.write(text)
