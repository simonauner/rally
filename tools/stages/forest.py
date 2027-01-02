"""Forest density and tree species along the stages from Skogliga grunddata (laser-scanned forest maps) and
SLU Skogskarta (tree species from satellite images and the national forest inventory) -> src/physics/real/forest.ts.
Usage: python3 -I tools/stages/forest.py [stages...] > src/physics/real/forest.ts  (all stages if none given)
Reads only the tiles or strips it needs from SLU's national GeoTIFFs over HTTP range requests and keeps them in
<stage>/sgd/. The values used are the vegetation ratio (Vegkvot, % of laser returns from vegetation), i.e. how much
of the ground the crowns cover, sampled every STEP m along the route at OFFSETS m to each side, the height of the
tallest trees (P95, the 95th percentile of the laser returns' heights) on each side, and the broadleaved trees'
and the pines' shares of the timber volume on each side."""
import array, json, math, os, struct, sys, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script's folder out
from lidar import sweref

HERE = os.path.dirname(os.path.abspath(__file__))
SGD = 'https://gis.slu.se/data/slu_skogliga_grunddata/SGD2/data/SGD2_{}.tif'
# Each layer is the species' share (%) of the volume; together they make 100 where there is forest.
SPECIES = 'https://gis.slu.se/data/slu_forest_map/2018/data/{}_andel.tif'
SPRUCES = ['Gran']
PINES = ['Tall', 'Contorta']
BROADLEAVES = ['Bjork', 'OvrLov', 'Ek', 'Bok']
STEP = 40
OFFSETS = list(range(10, 251, 20))
LEVELS = 26  # one letter a-z per value
MAX_HEIGHT = 30  # m, the top letter of the tree height
STAGES = ['varmskog', 'gardsjo', 'colins', 'bygdsiljum', 'back', 'andersvattnet', 'royalforest', 'angebackstorp', 'olme', 'kolksele', 'sarsjoliden', 'vannas', 'stensjon', 'lovhojden', 'vastervik', 'trafors', 'dremo', 'algsjotorp', 'karetorp', 'stocktorp', 'dalvik', 'nyalarsbo', 'saxronningen', 'vibberbo', 'tunkarlsbo', 'hemlinge', 'lisjo', 'staffas', 'bockhammar', 'godkarra', 'ormkarret', 'botvidstorp', 'trugsbo', 'gronlund', 'bjurerud', 'backelid', 'angebackstorp26', 'vannas_whole', 'sarsjoliden_whole', 'kolksele_whole', 'oknaby', 'klickesta', 'tybble', 'stubbetorp', 'knutsberg']

def get(url, a, n):
    req = urllib.request.Request(url, headers={'User-Agent': 'rally-sim-stage-tools/0.1', 'Range': f'bytes={a}-{a + n - 1}'})
    b = urllib.request.urlopen(req, timeout=120).read()
    assert len(b) == n, 'the server ignored the range request'
    return b

TYPES = {3: 'H', 4: 'I', 12: 'd', 16: 'Q'}

def layout(url):
    """The full-resolution image's size, tiling and where the tile offset and byte count arrays lie. Both BigTIFF
    with tiles (SGD) and classic TIFF with strips (the species maps) are read; a strip is a tile as wide as the image."""
    big = struct.unpack('<H', get(url, 2, 2))[0] == 43
    word, entry = ('<Q', 20) if big else ('<I', 12)
    off = struct.unpack(word, get(url, 8 if big else 4, 8 if big else 4))[0]
    n = struct.unpack('<Q' if big else '<H', get(url, off, 8 if big else 2))[0]
    b = get(url, off + (8 if big else 2), n * entry)
    tags = {}
    for i in range(n):
        e = b[i * entry:(i + 1) * entry]
        tag, typ = struct.unpack('<HH', e[:4])
        tags[tag] = (typ, e[entry - (8 if big else 4):])
    one = lambda t: struct.unpack('<' + TYPES[tags[t][0]], tags[t][1][:struct.calcsize(TYPES[tags[t][0]])])[0]
    ptr = lambda t: struct.unpack(word, tags[t][1])[0]
    at = lambda t: (ptr(t), TYPES[tags[t][0]])
    assert one(259) == 5 and one(258) == 16 and one(339) == 2, 'expected LZW-compressed int16'
    assert one(317) == 1 if 317 in tags else True, 'expected no predictor'
    scale = struct.unpack('<3d', get(url, ptr(33550), 24))
    tie = struct.unpack('<6d', get(url, ptr(33922), 48))
    tiled = 322 in tags
    tw, th = (one(322), one(323)) if tiled else (one(256), one(278))
    offsets, counts = (at(324), at(325)) if tiled else (at(273), at(279))
    return dict(w=one(256), h=one(257), tw=tw, th=th, offsets=offsets, counts=counts, px=scale[0], x0=tie[3], y0=tie[4])

def lzw(data):
    """TIFF LZW (MSB-first codes, early change)."""
    out = bytearray(); table = []; prev = None; nbits = 9; buf = 0; have = 0
    it = iter(data)
    while True:
        while have < nbits:
            byte = next(it, None)
            if byte is None: return bytes(out)
            buf = ((buf & 0xffff) << 8) | byte; have += 8
        have -= nbits; code = (buf >> have) & ((1 << nbits) - 1)
        if code == 256:
            table = [bytes([i]) for i in range(256)] + [b'', b'']; nbits = 9; prev = None; continue
        if code == 257: break
        if prev is None: entry = table[code]
        else:
            entry = table[code] if code < len(table) else prev + prev[:1]
            table.append(prev + entry[:1])
        out += entry; prev = entry
        if len(table) >= (1 << nbits) - 1 and nbits < 12: nbits += 1
    return bytes(out)

class Raster:
    def __init__(self, url, cache, offline=False):
        self.url = url; self.cache = os.path.join(cache, os.path.basename(url)[:-4])
        self.offline = offline
        if not offline: os.makedirs(self.cache, exist_ok=True)
        path = os.path.join(self.cache, 'layout.json')
        if not offline and not os.path.exists(path): json.dump(layout(self.url), open(path, 'w'))
        self.L = json.load(open(path)); self.tiles = {}; self.across = math.ceil(self.L['w'] / self.L['tw'])

    def tile(self, ti, tj):
        key = (ti, tj)
        if key in self.tiles: return self.tiles[key]
        # Kept compressed: a species strip is 2 MB unpacked.
        path = os.path.join(self.cache, f'{tj}_{ti}.lzw')
        if not os.path.exists(path):
            if self.offline: return None
            L = self.L; k = tj * self.across + ti
            (ob, of), (cb, cf) = L['offsets'], L['counts']
            off = struct.unpack('<' + of, get(self.url, ob + k * struct.calcsize(of), struct.calcsize(of)))[0]
            cnt = struct.unpack('<' + cf, get(self.url, cb + k * struct.calcsize(cf), struct.calcsize(cf)))[0]
            open(path, 'wb').write(get(self.url, off, cnt) if cnt else b'')
        raw = lzw(open(path, 'rb').read())
        n = self.L['tw'] * self.L['th']
        if len(self.tiles) > 32: self.tiles.clear()  # the route only needs a few at a time
        self.tiles[key] = array.array('h', raw[:n * 2]) if len(raw) >= n * 2 else None
        assert sys.byteorder == 'little', 'the rasters are little-endian'
        return self.tiles[key]

    def at(self, e, n):
        """The cell value at SWEREF99 TM (e, n), or None outside the data."""
        L = self.L
        col = int((e - L['x0']) / L['px']); row = int((L['y0'] - n) / L['px'])
        if not (0 <= col < L['w'] and 0 <= row < L['h']): return None
        t = self.tile(col // L['tw'], row // L['th'])
        if t is None: return None
        v = t[(row % L['th']) * L['tw'] + col % L['tw']]
        return None if v < 0 else v


def encode(row):
    """One row: the cover at each offset, left then right, then the tree height on the left and on the right, then
    the broadleaved share on the left and on the right, then the pines' share on the left and on the right."""
    letter = lambda v, top: chr(97 + round(max(0, min(top, v)) / top * (LEVELS - 1)))
    cover = ''.join(letter(60 if r[0] is None else r[0], 100) for r in row)
    sides = (row[:len(OFFSETS)], row[len(OFFSETS):])
    # Where the trees are: weighted by the cover. The height in metres, the species' shares in %.
    def weighted(side, k, scale):
        w = [(r[0], r[k]) for r in side if r[0] and r[k] is not None]
        return sum(c * v for c, v in w) / sum(c for c, v in w) * scale if w else 0
    heights = ''.join(letter(weighted(s, 1, 0.1), MAX_HEIGHT) for s in sides)
    broad = ''.join(letter(weighted(s, 2, 1), 100) for s in sides)
    pines = ''.join(letter(weighted(s, 3, 1), 100) for s in sides)
    return cover + heights + broad + pines

assert encode([(100, 200, 50, 40)] * len(OFFSETS) + [(0, None, None, None)] * len(OFFSETS)) == 'z' * len(OFFSETS) + 'a' * len(OFFSETS) + 'ramaka', 'encode'


def stage(name, stands=False, audit=None, roadside=False):
    D = os.path.join(HERE, name); route = json.load(open(D + '/route.json'))
    parts = json.load(open(D + '/config.json'))['parts']
    offline = audit is not None or roadside
    root = os.environ['RALLY_GEO'] if offline else os.environ.get('RALLY_GEO', HERE) if stands else HERE
    cache = os.path.join(root, name, 'sgd')
    R = Raster(SGD.format('Vegkvot'), cache, offline); H = Raster(SGD.format('P95'), cache, offline)
    if not offline: G, T, B = ([Raster(SPECIES.format(k), cache) for k in ks] for ks in (SPRUCES, PINES, BROADLEAVES))
    # Distances along the route in the same flat metres as pipeline.py, which the game's stages are built in.
    LAT0, LON0 = route[0]['lat'], route[0]['lon']; KX = 111320 * math.cos(math.radians(LAT0)); KY = 110540
    P = [((p['lon'] - LON0) * KX, (p['lat'] - LAT0) * KY) for p in route]; S = [0.0]
    for a, b in zip(P, P[1:]): S.append(S[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    near = lambda r, e, n: [r.at(e + dx * r.L['px'], n + dz * r.L['px']) for dx in (-1, 0, 1) for dz in (-1, 0, 1)]
    def mean(r, e, n):
        # Mean over 3 x 3 cells (30 m), so single gaps and single trees don't flicker.
        vs = [v for v in near(r, e, n) if v is not None]
        return sum(vs) / len(vs) if vs else None
    def species(e, n):
        """The broadleaved trees' and the pines' shares (%) of the volume over 3 x 3 cells (37.5 m), None without forest."""
        g, t, b = (sum(v or 0 for r in rs for v in near(r, e, n)) for rs in (G, T, B))
        total = g + t + b
        return (b / total * 100, t / total * 100) if total else (None, None)
    def sample(x, z):
        """Crown cover (%), the height of the tallest trees (P95, dm), the broadleaved and the pines' shares (%) at (x, z)."""
        e, n = sweref(LAT0 + z / KY, LON0 + x / KX)
        if roadside:
            return R.at(e, n), H.at(e, n)
        if offline:
            # Keep zero cover separate from missing data. Height is in decimetres.
            return R.at(e, n), H.at(e, n), mean(R, e, n), mean(H, e, n)
        return (mean(R, e, n), mean(H, e, n), *species(e, n))
    def row(d, offsets=OFFSETS):
        i = max(0, min(len(S) - 2, next((k for k in range(len(S) - 1) if S[k + 1] >= d), len(S) - 2)))
        t = (d - S[i]) / ((S[i + 1] - S[i]) or 1); hx, hz = P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]; L = math.hypot(hx, hz) or 1
        x, z = P[i][0] + hx * t, P[i][1] + hz * t
        nx, nz = -hz / L, hx / L  # left of the direction of travel
        return [sample(x + nx * o * side, z + nz * o * side) for side in (1, -1) for o in offsets]
    out = {}
    for pn, a, b in parts:
        if roadside:
            # ASCII 40..90 gives 51 levels, safe in a single-quoted string.
            def encode_pair(pair):
                cover, height = pair
                if cover is None or height is None: return '!!'
                return chr(40 + min(50, round(cover / 2))) + chr(40 + min(50, round(height / 6)))
            out[pn] = ''.join(encode_pair(pair) for d in range(a, b + 10, 10)
                              for pair in row(d, [10, 20, 30, 40]))
            continue
        if offline:
            distances = [10, 20, 30, 40]
            for d in range(a, b + 1, 10):
                for i, values in enumerate(row(d, distances)):
                    offset = distances[i % len(distances)] * (1 if i < len(distances) else -1)
                    audit.writerow([pn, d - a, offset, *(round(v, 2) if v is not None else '' for v in values)])
            continue
        if stands:
            # Two sides of four samples each. Shared by tree placement and rendering.
            out[pn] = ''.join(encode_stand(cell) for d in range(a, b + 20, 20)
                              for cell in row(d, [10, 30, 50, 70]))
            continue
        rows = [row(d) for d in range(a, b + 1, STEP)]
        vals = [c for r in rows for c, h, b, t in r if c is not None]
        share = lambda k: (lambda vs: round(sum(vs) / len(vs)) if vs else '-')([v[k] for r in rows for v in r if v[k] is not None])
        missing = 1 - len(vals) / (len(rows) * len(rows[0]))
        print(f'{name} {pn}: cover {round(sum(vals) / len(vals)) if vals else "-"} %, broadleaved {share(2)} %, pine {share(3)} %, missing {missing:.0%}', file=sys.stderr)
        # A part mostly outside the scanned area keeps the game's noise; scattered gaps count as ordinary forest.
        if missing > 0.2: continue
        out[pn] = ''.join(encode(r) for r in rows)
    return out


def encode_stand(cell):
    cover, height, broad, pine = cell
    if None in cell or not height:
        return '----'
    def letter(v, top):
        return chr(97 + round(max(0, min(1, v / top)) * 25))
    return letter(cover, 100) + letter(height, 300) + letter(broad, 100) + letter(pine, 100)


if __name__ == '__main__' and sys.argv[1:2] == ['--audit']:
    import csv
    writer = csv.writer(sys.stdout, lineterminator='\n')
    writer.writerow(['part', 'along_m', 'left_m', 'cover_pct', 'p95_dm', 'mean_cover_pct', 'mean_p95_dm'])
    for name in sys.argv[2:] or STAGES:
        stage(name, audit=writer)
    sys.exit(0)


if __name__ == '__main__' and sys.argv[1:2] in (['--stands'], ['--roadside']):
    roadside = sys.argv[1] == '--roadside'
    print(f'// Generated by tools/stages/forest.py {sys.argv[1]}. Same sources as forest.ts.')
    print('export const ' + ('roadside' if roadside else 'stands') + ': Readonly<Record<string, string>> = {')
    for name in sys.argv[2:] or STAGES:
        for part, data in stage(name, stands=True, roadside=roadside).items():
            print(f"  {json.dumps(part, ensure_ascii=False)}: '{data}',")
    print('};')
    sys.exit()

if __name__ == '__main__':
    all_ = {}
    for n in sys.argv[1:] or STAGES: all_.update(stage(n))
    print(f'''/**
 * The forest along the stages, one row every {STEP} m along the road from the part's start: how much of the ground
 * the tree crowns cover (0-1, as the letters a-z) at each of FOREST_OFFSETS m to the left and then the same to the
 * right, then the height of the tallest trees (0-{MAX_HEIGHT} m, a-z) on the left and on the right, then the share of
 * broadleaved trees (birch, aspen, oak, beech and others; 0-1, a-z) on the left and on the right, then the share of
 * pines (Scots and lodgepole; 0-1, a-z) on the left and on the right; the rest are spruces.
 * Generated by tools/stages/forest.py.
 *
 * Sources: Skogliga grunddata (vegetation ratio and 95th percentile height from Lantmäteriet's laser scanning),
 * Skogsstyrelsen and SLU, open data (https://www.skogsstyrelsen.se/skogligagrunddata); SLU Skogskarta 2018 (each
 * tree species' share of the volume), SLU, open data (https://www.slu.se/skogskarta).
 */

export const FOREST_STEP = {STEP};
export const FOREST_OFFSETS = {json.dumps(OFFSETS)};
export const FOREST_MAX_HEIGHT = {MAX_HEIGHT};

export const FOREST: Record<string, string> = {{''')
    for pn, s in all_.items(): print(f"  '{pn}': '{s}',")
    print('};')
