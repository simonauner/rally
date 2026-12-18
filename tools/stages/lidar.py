"""Lantmäteriet's terrain model (Markhöjdmodell: laser-scanned ground, 1 m grid, CC BY 4.0) for the stages: the
road surface's height along a route, and pictures to check the route against the road the scan shows and to redraw it.

Needs a Geotorget login with the product ordered (free): LM_USER and LM_PASS in the environment. The model is read
in 512 x 512 m blocks from its 10 x 10 km Cloud Optimized GeoTIFFs and kept in the geodata folder ($RALLY_GEO/dtm,
~/Documents/rally/geo/dtm by default); without the login only the blocks kept there are read.

Usage, from the repo root:
  python3 -I tools/stages/lidar.py <config.json> sheet out.png
      One 400 m crop per km along route.json: the route red, the road surface found beside it blue.
  python3 -I tools/stages/lidar.py <config.json> box S W N E out.png
      A 1 m hillshade of the box (degrees), the route red and the roads in <stage>/map.osm green, to draw on.
  python3 -I tools/stages/lidar.py <config.json> trace drawn.png S W N E
      A bright green line drawn on a 'box' picture, from where it leaves the route to where it joins it again,
      replaces the route between those points. Dead ends and loose pieces of green are left out.
pipeline.py's 'parts' step calls heights() for elev.json.
"""
import collections, json, math, os, struct, sys, urllib.error, urllib.request, zlib, base64

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from osm import GEO
CACHE = os.path.join(GEO, 'dtm')
NODATA = -9999.0


def sweref(lat, lon):
    """WGS84 -> SWEREF 99 TM (easting, northing), Lantmäteriet's Gauss-Krüger formulas."""
    a = 6378137.0; f = 1 / 298.257222101; e2 = f * (2 - f); n = f / (2 - f)
    ar = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64)
    A = e2; B = (5 * e2 ** 2 - e2 ** 3) / 6; C = (104 * e2 ** 3 - 45 * e2 ** 4) / 120; D = 1237 * e2 ** 4 / 1260
    b1 = n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16 + 41 * n ** 4 / 180
    b2 = 13 * n ** 2 / 48 - 3 * n ** 3 / 5 + 557 * n ** 4 / 1440
    b3 = 61 * n ** 3 / 240 - 103 * n ** 4 / 140
    b4 = 49561 * n ** 4 / 161280
    phi = math.radians(lat); dl = math.radians(lon - 15)
    s = math.sin(phi)
    ps = phi - s * math.cos(phi) * (A + B * s ** 2 + C * s ** 4 + D * s ** 6)
    xi = math.atan(math.tan(ps) / math.cos(dl)); eta = math.atanh(math.cos(ps) * math.sin(dl))
    N = 0.9996 * ar * (xi + b1 * math.sin(2 * xi) * math.cosh(2 * eta) + b2 * math.sin(4 * xi) * math.cosh(4 * eta)
                       + b3 * math.sin(6 * xi) * math.cosh(6 * eta) + b4 * math.sin(8 * xi) * math.cosh(8 * eta))
    E = 0.9996 * ar * (eta + b1 * math.cos(2 * xi) * math.sinh(2 * eta) + b2 * math.cos(4 * xi) * math.sinh(4 * eta)
                       + b3 * math.cos(6 * xi) * math.sinh(6 * eta) + b4 * math.cos(8 * xi) * math.sinh(8 * eta)) + 500000
    return E, N


def unsweref(E, N):
    """SWEREF 99 TM -> WGS84 (lat, lon), the inverse of sweref()."""
    a = 6378137.0; f = 1 / 298.257222101; e2 = f * (2 - f); n = f / (2 - f)
    ar = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64)
    d1 = n / 2 - 2 * n ** 2 / 3 + 37 * n ** 3 / 96 - n ** 4 / 360
    d2 = n ** 2 / 48 + n ** 3 / 15 - 437 * n ** 4 / 1440
    d3 = 17 * n ** 3 / 480 - 37 * n ** 4 / 840
    d4 = 4397 * n ** 4 / 161280
    As = e2 + e2 ** 2 + e2 ** 3 + e2 ** 4; Bs = -(7 * e2 ** 2 + 17 * e2 ** 3 + 30 * e2 ** 4) / 6
    Cs = (224 * e2 ** 3 + 889 * e2 ** 4) / 120; Ds = -(4279 * e2 ** 4) / 1260
    xi = N / (0.9996 * ar); eta = (E - 500000) / (0.9996 * ar)
    xp = xi - sum(d * math.sin(2 * k * xi) * math.cosh(2 * k * eta) for k, d in ((1, d1), (2, d2), (3, d3), (4, d4)))
    ep = eta - sum(d * math.cos(2 * k * xi) * math.sinh(2 * k * eta) for k, d in ((1, d1), (2, d2), (3, d3), (4, d4)))
    ps = math.asin(math.sin(xp) / math.cosh(ep)); dl = math.atan(math.sinh(ep) / math.cos(xp)); s = math.sin(ps)
    return math.degrees(ps + s * math.cos(ps) * (As + Bs * s ** 2 + Cs * s ** 4 + Ds * s ** 6)), 15 + math.degrees(dl)


assert abs(sweref(62, 15)[0] - 500000) < 1e-6, 'SWEREF 99 TM: the central meridian lies at easting 500 000'
assert all(abs(u - v) < 1e-8 for p in ((64.3, 20.5), (59.38, 13.5)) for u, v in zip(unsweref(*sweref(*p)), p)), 'unsweref() undoes sweref()'


# --- the model ---------------------------------------------------------------------------------------------------

def _get(path, a, b):
    """Bytes a..b of a tile file, or None where the model has no tile (at sea, outside Sweden)."""
    user, password = os.environ.get('LM_USER'), os.environ.get('LM_PASS')
    if not user or not password: sys.exit('lidar.py: set LM_USER and LM_PASS (the Geotorget login)')
    auth = base64.b64encode(f'{user}:{password}'.encode()).decode()
    req = urllib.request.Request(f'https://dl1.lantmateriet.se/hojd/data/grid/mhm/{path}', headers={'Range': f'bytes={a}-{b}', 'Authorization': f'Basic {auth}'})
    try:
        return urllib.request.urlopen(req, timeout=60).read()
    except urllib.error.HTTPError as e:
        if e.code == 404: return None
        raise


_headers, _blocks = {}, {}


def _header(te, tn):
    """The full-resolution layout of tile (te, tn) in 10 km units: its predictor and block offsets and sizes."""
    if (te, tn) not in _headers:
        path = f'{tn // 10}_{te // 10}/m{tn}_{te}.tif'
        h = _get(path, 0, 16383)
        if h is None:
            _headers[(te, tn)] = None
        else:
            u16 = lambda o: struct.unpack_from('<H', h, o)[0]; u32 = lambda o: struct.unpack_from('<I', h, o)[0]
            assert h[:4] == b'II*\0', 'a little-endian classic TIFF'
            ifd = u32(4); tags = {}
            for i in range(u16(ifd)):
                e = ifd + 2 + 12 * i; tag, typ, cnt = struct.unpack_from('<HHI', h, e)
                tags[tag] = (typ, cnt, e + 8 if cnt * (2 if typ == 3 else 4) <= 4 else u32(e + 8))
            one = lambda t: (u16 if tags[t][0] == 3 else u32)(tags[t][2])
            table = lambda t: struct.unpack_from(f'<{tags[t][1]}I', h, tags[t][2])
            # Lantmäteriet's tiles: float32 in 512 px blocks, deflate, predictor 3 (floating point) or none, 1 m pixels.
            # Most cover 10 x 10 km; some along the coast and the border less, so the size and corner come from the tags.
            assert one(322) == 512 and one(323) == 512 and one(259) == 8 and one(339) == 3 and one(258) == 32, 'an unexpected layout'
            sx, sy = struct.unpack_from('<2d', h, tags[33550][2]); _, _, _, x0, y0, _ = struct.unpack_from('<6d', h, tags[33922][2])
            assert sx == 1 and sy == 1, 'pixels of 1 m'
            _headers[(te, tn)] = dict(path=path, pred=one(317) if 317 in tags else 1, off=table(324), cnt=table(325),
                                      w=one(256), h=one(257), across=-(-one(256) // 512), x0=x0, y0=y0)
    return _headers[(te, tn)]


def _block(te, tn, bx, by):
    """A 512 x 512 block of heights (row by row from the north-west), or None."""
    key = (te, tn, bx, by)
    if key not in _blocks:
        f = os.path.join(CACHE, f'{tn}_{te}_{by}_{bx}.f32')
        if os.path.exists(f):
            _blocks[key] = struct.unpack(f'<{512 * 512}f', open(f, 'rb').read())
        else:
            H = _header(te, tn)
            if H is None:
                _blocks[key] = None
                return None
            b = by * H['across'] + bx
            raw = zlib.decompress(_get(H['path'], H['off'][b], H['off'][b] + H['cnt'][b] - 1))
            if H['pred'] == 3:
                # Each row holds the pixels' most significant bytes first, then the next, as differences.
                out = bytearray(len(raw)); W = 512
                for r in range(W):
                    row = bytearray(raw[r * W * 4:(r + 1) * W * 4]); acc = 0
                    for i in range(len(row)): acc = (acc + row[i]) & 255; row[i] = acc
                    out[r * W * 4:(r + 1) * W * 4] = bytes(x for i in range(W) for x in (row[3 * W + i], row[2 * W + i], row[W + i], row[i]))
                raw = bytes(out)
            os.makedirs(CACHE, exist_ok=True)
            open(f, 'wb').write(raw)
            _blocks[key] = struct.unpack(f'<{512 * 512}f', raw)
    return _blocks[key]


def ground(E, N):
    """The ground height (m, RH 2000) of the 1 m pixel at (E, N) in SWEREF 99 TM, or None; without the login, None also
    outside the kept blocks."""
    te, tn = int(E // 10000), int(N // 10000)
    if not os.environ.get('LM_USER'):
        # A full 10 x 10 km tile: its corner is at the tile's own corner, as for all the stages' tiles.
        col, row = int(E - te * 10000), int((tn + 1) * 10000 - N)
        key = (te, tn, col // 512, row // 512)
        if key not in _blocks and not os.path.exists(os.path.join(CACHE, f'{tn}_{te}_{row // 512}_{col // 512}.f32')):
            _blocks[key] = None
        B = _block(te, tn, col // 512, row // 512)
        v = B and B[(row % 512) * 512 + col % 512]
        return None if v is None or v == NODATA else v
    H = _header(te, tn)
    if H is None: return None
    col, row = int(E - H['x0']), int(H['y0'] - N)
    if not (0 <= col < H['w'] and 0 <= row < H['h']): return None
    B = _block(te, tn, col // 512, row // 512)
    v = B[(row % 512) * 512 + col % 512]
    return None if v == NODATA else v


# --- the road surface beside a line ------------------------------------------------------------------------------

HALF = 15  # half a cross-section (m)


def road(E, N, nx, ny):
    """The road in the cross-section through (E, N) along the unit normal (nx, ny): (offset m, height m), or None.
    The road is the flattest, most level 5 m within 10 m of the line, best raised over ditches on both sides."""
    h = [ground(E + nx * t, N + ny * t) for t in range(-HALF, HALF + 1)]
    best = None
    for c in range(-10, 11):
        k = c + HALF; win = h[k - 2:k + 3]
        if None in win: continue
        m = sum(win) / 5; slope = (win[4] - win[0]) / 4
        rms = math.sqrt(sum((win[j] - (m + slope * (j - 2))) ** 2 for j in range(5)) / 5)
        sides = [v for v in h[max(0, k - 7):k - 2] if v is not None], [v for v in h[k + 3:k + 8] if v is not None]
        raised = min(max(0, min(1, m - min(s))) for s in sides) if all(sides) else 0
        score = rms + 0.3 * abs(slope) - 0.08 * raised + 0.006 * abs(c)
        if best is None or score < best[0]: best = (score, c, m)
    return best and best[1:]


# A road's flat top: no further than this from the plane through its middle 5 m (m), and out to at most REACH m;
# wider than FLAT_MAX m it lies level with the ground beside it, where no edge shows.
FLAT = 0.12
REACH = 20
FLAT_MAX = 13


def road_width(E, N, nx, ny):
    """The width (m) of the road's flat top in the cross-section through (E, N) along the unit normal (nx, ny): out from
    the road() found there while the ground keeps to the plane of its middle 5 m (its crossfall), the shoulders with it;
    None where no road is found. Where the road lies level with the ground beside it, it runs on to 2 REACH + 1."""
    r = road(E, N, nx, ny)
    if not r: return None
    c, m = r
    h = {t: ground(E + nx * t, N + ny * t) for t in range(c - REACH, c + REACH + 1)}
    mid = [(t, h[t]) for t in range(c - 2, c + 3) if h[t] is not None]
    slope = sum((t - c) * (v - m) for t, v in mid) / (sum((t - c) ** 2 for t, _ in mid) or 1)
    edge = []
    for d in (1, -1):
        t = c
        while abs(t + d - c) <= REACH and h[t + d] is not None and abs(h[t + d] - (m + slope * (t + d - c))) < FLAT: t += d
        edge.append(t)
    return edge[0] - edge[1] + 1


def heights(lls):
    """The road surface's height at each point of a line [(lat, lon)...]: the line's own pixel where no road is found,
    None where the model has nothing."""
    EN = [sweref(*p) for p in lls]; out = []
    for i, (E, N) in enumerate(EN):
        a, b = EN[max(0, i - 1)], EN[min(len(EN) - 1, i + 1)]
        L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
        found = road(E, N, -(b[1] - a[1]) / L, (b[0] - a[0]) / L)
        out.append(found[1] if found else ground(E, N))
    return out


# --- pictures ----------------------------------------------------------------------------------------------------

def write_png(path, w, h, rgb):
    raw = b''.join(b'\0' + bytes(rgb[y * w * 3:(y + 1) * w * 3]) for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b''))


def read_png(path):
    """(width, height, RGB bytes) of an 8-bit RGB or RGBA PNG."""
    d = open(path, 'rb').read(); i = 8; idat = b''
    while i < len(d):
        n, t = struct.unpack('>I4s', d[i:i + 8]); c = d[i + 8:i + 8 + n]; i += 12 + n
        if t == b'IHDR': w, h, depth, ctype = struct.unpack('>IIBB', c[:10])
        elif t == b'IDAT': idat += c
    assert depth == 8 and ctype in (2, 6), 'an 8-bit RGB or RGBA PNG'
    bpp = 3 if ctype == 2 else 4; raw = zlib.decompress(idat); stride = w * bpp; prev = bytearray(stride); rgb = bytearray(w * h * 3)
    for y in range(h):
        f = raw[y * (stride + 1)]; line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for x in range(stride):
            a = line[x - bpp] if x >= bpp else 0; b = prev[x]; c = prev[x - bpp] if x >= bpp else 0
            if f == 1: line[x] = (line[x] + a) & 255
            elif f == 2: line[x] = (line[x] + b) & 255
            elif f == 3: line[x] = (line[x] + (a + b) // 2) & 255
            elif f == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        for x in range(w): rgb[(y * w + x) * 3:(y * w + x) * 3 + 3] = line[x * bpp:x * bpp + 3]
        prev = line
    return w, h, rgb


class Picture:
    """A hillshade of a SWEREF box, 1 m per pixel, north up, with lines drawn on it."""

    def __init__(self, E0, N1, w, h):
        self.E0, self.N1, self.w, self.h = E0, N1, w, h
        g = [[ground(E0 + x, N1 - y) or 0.0 for x in range(w)] for y in range(h)]
        self.rgb = bytearray(w * h * 3)
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                # Slopes exaggerated three times, the sun in the north-west 45° up.
                dx = (g[y][x + 1] - g[y][x - 1]) * 1.5; dy = (g[y - 1][x] - g[y + 1][x]) * 1.5
                v = (1 - 0.707 * (dy * 0.707 - dx * 0.707)) / math.sqrt(1 + dx * dx + dy * dy) * 0.707
                self.rgb[(y * w + x) * 3:(y * w + x) * 3 + 3] = bytes([max(0, min(255, int(v * 255)))] * 3)

    def dot(self, E, N, col, r=0):
        cx, cy = int(E - self.E0), int(self.N1 - N)
        for y in range(cy - r, cy + r + 1):
            for x in range(cx - r, cx + r + 1):
                if 0 <= x < self.w and 0 <= y < self.h: self.rgb[(y * self.w + x) * 3:(y * self.w + x) * 3 + 3] = bytes(col)

    def line(self, EN, col, r=0):
        for a, b in zip(EN, EN[1:]):
            n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1])))
            for k in range(n + 1): self.dot(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, col, r)


RED, GREEN, BLUE = (230, 40, 40), (40, 170, 60), (40, 110, 255)


def box_frame(S, W, N, E):
    """The SWEREF frame (E0, N1, w, h) holding a lat/lon box."""
    corners = [sweref(la, lo) for la in (S, N) for lo in (W, E)]
    E0, E1 = min(c[0] for c in corners), max(c[0] for c in corners)
    N0, N1 = min(c[1] for c in corners), max(c[1] for c in corners)
    return int(E0), int(N1) + 1, int(E1 - E0), int(N1 - N0)


def resample(EN, step):
    """Points every `step` m along a line."""
    out = [EN[0]]; left = step
    for a, b in zip(EN, EN[1:]):
        d = math.hypot(b[0] - a[0], b[1] - a[1]); t = 0
        while d - t >= left:
            t += left; out.append((a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d)); left = step
        left -= d - t
    return out


def main():
    cfg_path, cmd, args = sys.argv[1], sys.argv[2], sys.argv[3:]
    D = os.path.dirname(os.path.abspath(cfg_path))
    route = json.load(open(f'{D}/route.json'))
    EN = [sweref(p['lat'], p['lon']) for p in route]

    if cmd == 'sheet':
        S = 400; pts = resample(EN, 20)
        normals = []
        for i in range(len(pts)):
            a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]; L = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
            normals.append((-(b[1] - a[1]) / L, (b[0] - a[0]) / L))
        found = [road(*p, *n) for p, n in zip(pts, normals)]
        offs = sorted(abs(f[0]) for f in found if f)
        print(f'{len(pts)} cross-sections, |offset| to the road surface: median {offs[len(offs) // 2]} m, 90 % {offs[int(len(offs) * 0.9)]} m', file=sys.stderr)
        tiles = []
        for i in range(25, len(pts), 50):
            pic = Picture(int(pts[i][0]) - S // 2, int(pts[i][1]) + S // 2, S, S)
            pic.line(EN, RED)
            for p, n, f in zip(pts, normals, found):
                if f: pic.dot(p[0] + n[0] * f[0], p[1] + n[1] * f[0], BLUE, 1)
            tiles.append(pic.rgb)
        cols = 7; rows = (len(tiles) + cols - 1) // cols; W = cols * S
        out = bytearray(W * rows * S * 3)
        for t, img in enumerate(tiles):
            ox, oy = (t % cols) * S, (t // cols) * S
            for y in range(S): out[((oy + y) * W + ox) * 3:((oy + y) * W + ox + S) * 3] = img[y * S * 3:(y + 1) * S * 3]
        write_png(args[0], W, rows * S, out)
        print(f'{args[0]}: one crop per km, km 0 top left', file=sys.stderr)

    elif cmd == 'box':
        S_, W_, N_, E_ = map(float, args[:4])
        pic = Picture(*box_frame(S_, W_, N_, E_))
        if os.path.exists(f'{D}/map.osm'):
            import xml.etree.ElementTree as ET
            root = ET.parse(f'{D}/map.osm').getroot(); nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in root.iter('node')}
            for w in root.iter('way'):
                if any(t.get('k') == 'highway' for t in w.iter('tag')):
                    pic.line([sweref(*nodes[r.get('ref')]) for r in w.iter('nd') if r.get('ref') in nodes], GREEN)
        pic.line(EN, RED)
        write_png(args[4], pic.w, pic.h, pic.rgb)
        print(f'{args[4]}: draw the new road in bright green (pure #00ff00 is safest), then run trace with the same box', file=sys.stderr)

    elif cmd == 'trace':
        E0, N1, w, h = box_frame(*map(float, args[1:5]))
        pw, ph, rgb = read_png(args[0])
        assert (pw, ph) == (w, h), f'the picture is {pw} x {ph}, the box {w} x {h}: give the box it was made with'
        mask = {(x, y) for y in range(h) for x in range(w) if rgb[(y * w + x) * 3 + 1] > 200 and rgb[(y * w + x) * 3] < 120 and rgb[(y * w + x) * 3 + 2] < 120}
        assert mask, 'no bright green line in the picture'
        # Gaps of a few pixels, where one stroke meets another, are bridged.
        mask = {(x + dx, y + dy) for x, y in mask for dx in range(-3, 4) for dy in range(-3, 4)}
        at = lambda p: (E0 + p[0] + 0.5, N1 - p[1] - 0.5)
        # The route as pixels, each with the index of the route segment through it.
        rpx = {}
        for i in range(len(EN) - 1):
            (e1, n1), (e2, n2) = EN[i], EN[i + 1]; n = max(1, int(math.hypot(e2 - e1, n2 - n1) * 2))
            for k in range(n + 1): rpx.setdefault((int(e1 + (e2 - e1) * k / n - E0), int(N1 - n1 - (n2 - n1) * k / n)), i)
        # Where the drawn line meets the route: drawn pixels within 4 px of it, grouped where they touch each other.
        R = range(-4, 5)
        touch = {}
        for p in mask:
            idx = [rpx[q] for q in ((p[0] + dx, p[1] + dy) for dx in R for dy in R) if q in rpx]
            if idx: touch[p] = min(idx)
        assert touch, 'the drawn line does not reach the route'
        groups, seen = [], set()
        for p in touch:
            if p in seen: continue
            g, q = [p], collections.deque([p]); seen.add(p)
            while q:
                c = q.popleft()
                for d in ((c[0] + dx, c[1] + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                    if d in touch and d not in seen: seen.add(d); g.append(d); q.append(d)
            groups.append(g)
        # The drawn piece that ties together the longest stretch of route; pieces that only follow the route, or that
        # don't reach it, are left out.
        comp = {}
        for p in mask:
            if p in comp: continue
            comp[p] = p; q = collections.deque([p])
            while q:
                c = q.popleft()
                for d in ((c[0] + dx, c[1] + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                    if d in mask and d not in comp: comp[d] = p; q.append(d)
        pieces = collections.defaultdict(list)
        for g in groups: pieces[comp[g[0]]].append(g)
        span = lambda gs: max(touch[p] for g in gs for p in g) - min(touch[p] for g in gs for p in g)
        best = max((gs for gs in pieces.values() if len(gs) > 1), key=span, default=None)
        assert best, 'the drawn line meets the route in one place only: draw it from where it leaves the route to where it joins it again'
        first = min(best, key=lambda g: min(touch[p] for p in g)); last = max(best, key=lambda g: max(touch[p] for p in g))
        # The shortest drawn path between them; dead ends and loose pieces are left out.
        prev = {p: None for p in first}; q = collections.deque(first); goal = set(last); end = None
        while q and end is None:
            c = q.popleft()
            for d in ((c[0] + dx, c[1] + dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)):
                if d in mask and d not in prev:
                    prev[d] = c; q.append(d)
                    if d in goal: end = d; break
        assert end is not None, 'the drawn line is broken between where it leaves the route and where it joins it again'
        path = [end]
        while prev[path[-1]] is not None: path.append(prev[path[-1]])
        path.reverse()
        # Smoothed over 9 px, a point every 6 px.
        drawn = [at((sum(x for x, _ in path[max(0, i - 4):i + 5]) / len(path[max(0, i - 4):i + 5]), sum(y for _, y in path[max(0, i - 4):i + 5]) / len(path[max(0, i - 4):i + 5]))) for i in range(0, len(path), 6)]
        a, b = touch[path[0]], touch[path[-1]]
        new = drawn[1:-1]
        # OSM road nodes on the drawn line join it, so the 'parts' step finds the junctions there (it matches nodes exactly).
        if os.path.exists(f'{D}/map.osm') and len(new) > 1:
            import xml.etree.ElementTree as ET
            root = ET.parse(f'{D}/map.osm').getroot()
            used = {r.get('ref') for w in root.iter('way') if any(t.get('k') == 'highway' for t in w.iter('tag')) for r in w.iter('nd')}
            lo_e, hi_e = min(p[0] for p in new) - 10, max(p[0] for p in new) + 10
            lo_n, hi_n = min(p[1] for p in new) - 10, max(p[1] for p in new) + 10
            along = [0.0]
            for p, q in zip(new, new[1:]): along.append(along[-1] + math.hypot(q[0] - p[0], q[1] - p[1]))
            keep = []
            for nd in root.iter('node'):
                if nd.get('id') not in used: continue
                E, N = sweref(float(nd.get('lat')), float(nd.get('lon')))
                if not (lo_e < E < hi_e and lo_n < N < hi_n): continue
                best = None
                for i, (p, q) in enumerate(zip(new, new[1:])):
                    vx, vy = q[0] - p[0], q[1] - p[1]; L2 = vx * vx + vy * vy or 1e-9
                    t = max(0.0, min(1.0, ((E - p[0]) * vx + (N - p[1]) * vy) / L2))
                    d = math.hypot(p[0] + vx * t - E, p[1] + vy * t - N)
                    if best is None or d < best[0]: best = (d, along[i] + t * math.sqrt(L2))
                if best[0] < 6: keep.append((best[1], (float(nd.get('lat')), float(nd.get('lon')))))
            # In order along the line; drawn points within 3 m of a node give way to it.
            nodes_at = sorted(keep)
            merged = [(s, ('drawn', p)) for s, p in zip(along, new) if all(abs(s - k) > 3 for k, _ in nodes_at)] + [(s, ('osm', ll)) for s, ll in nodes_at]
            merged.sort(key=lambda m: m[0])
            print(f'{len(nodes_at)} OSM road nodes on the drawn line', file=sys.stderr)
            new = [m[1] for m in merged]
        else:
            new = [('drawn', p) for p in new]
        # OSM nodes keep their exact coordinates, so they match the extract.
        points = [{'lat': round(v[0], 7), 'lon': round(v[1], 7)} if kind == 'osm' else dict(zip(('lat', 'lon'), (round(c, 7) for c in unsweref(*v)))) for kind, v in new]
        dist = lambda pts: sum(math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(pts, pts[1:]))
        print(f'route points {a + 1}..{b} ({dist(EN[a:b + 2]):.0f} m) replaced by {len(points)} points ({dist([EN[a]] + [sweref(p["lat"], p["lon"]) for p in points] + [EN[b + 1]]):.0f} m)', file=sys.stderr)
        out = route[:a + 1] + points + route[b + 1:]
        json.dump(out, open(f'{D}/route.json', 'w'))

    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
