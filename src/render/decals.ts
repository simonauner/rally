/**
 * Decals: start numbers on the front doors, hood and roof, and sponsor logos.
 * Everything is drawn on a canvas in car coordinates and read in the body shader from the panels'
 * rest position, so the decals follow along when the panels dent.
 */
import * as THREE from 'three/webgpu';
import { abs, color, dFdx, dFdy, float, mix, select, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import type { Decor, Livery, LiveryShape, Sponsor } from '../physics/params';
import { rng } from '../physics/rng';
import { soraRally } from './bodies/soraRally';
import type { BodyShape } from './bodies/shape';
import { drawLogo } from './logos';
import { detailTexture } from './detailTexture';

type Range = readonly [number, number];

/** Pixels per metre, margin around each field, canvas size. */
const S = 400;
const M = 16;
const W = 2048;
const H = 1408;
/**
 * Left side at the top, right side below. At the bottom, seen from above: the boot lid and roof readable
 * from behind (as from the chase camera) and the hood in between readable from the front (as in the menus).
 */
const ROW = 320;
const TOPS = 672;
const TRUNK_X = 344;
const HOOD_X = W / 2;
const ROOF_X = 1704;
/** Canvas row of y = 0 on the tail panel, below the boot lid in its column, read from behind. */
const TAIL_Y0 = 1300;
const FONT = '"Arial Black", "Helvetica Neue", Arial, sans-serif';

/** The start number follows the car model, so the same car always carries the same number. */
export const startNumber = (name: string) => ([...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 98) + 2;

/**
 * The outlines of a livery's shape whose corners are given in metres. A torn one is drawn with its flecks. Always the
 * same for the same shape, so both sides of the car match.
 */
function outlines({ edge }: LiveryShape, at: [number, number][]): [number, number][][] {
  const next = (i: number) => at[(i + 1) % at.length]!;
  if (edge === 'flowing')
    // Quadratic curves from the middle of each edge to the next, with the corners as control points.
    return [
      at.flatMap(([x, y], i) => {
        const [px, py] = at.at(i - 1)!;
        const [nx, ny] = next(i);
        return Array.from({ length: 12 }, (_, k): [number, number] => {
          const t = k / 12;
          const [a, c] = [(1 - t) ** 2 / 2, t ** 2 / 2];
          const own = 1 - a - c;
          return [a * px + own * x + c * nx, a * py + own * y + c * ny];
        });
      }),
    ];
  if (edge !== 'torn') return [at];
  const random = rng(at.length * 7919 + Math.round(at[0]![0] * 1000));
  const flecks: [number, number][][] = [];
  const torn = at.flatMap(([x, y], i) => {
    const [nx, ny] = next(i);
    const length = Math.hypot(nx - x, ny - y);
    const [ux, uy] = [(nx - x) / length, (ny - y) / length];
    const out: [number, number][] = [];
    let drift = 0;
    for (let d = 0; d < length; d += 0.008 + random() * 0.03) {
      // An edge that wanders, with small nicks and now and then a long rip that leans along it.
      drift = drift * 0.93 + (random() - 0.5) * 0.035;
      const rip = random() < 0.08 ? 0.05 + random() * 0.08 : random() * 0.012;
      const off = drift + (random() < 0.5 ? -1 : 1) * rip * 0.6;
      out.push([x + ux * (d + rip) - uy * off, y + uy * (d + rip) + ux * off]);
      if (random() < 0.16) {
        const [away, r] = [(random() < 0.5 ? -1 : 1) * (0.03 + random() * 0.07), 0.004 + random() * 0.012];
        const [cx, cy] = [x + ux * d - uy * away, y + uy * d + ux * away];
        flecks.push([0, 1, 2, 3, 4].map((k) => [cx + Math.cos(k * 1.26) * r * (1 + random() * 1.5), cy + Math.sin(k * 1.26) * r * (0.6 + random() * 0.6)]));
      }
    }
    return out;
  });
  return [torn, ...flecks];
}

/** What a livery is drawn from, apart from its sponsor. */
type Pattern = Omit<Livery, 'paint' | 'sponsor' | 'large'>;

/** The historic stripes' colours, from the lowest up. */
const SEVENTIES = ['#7a2318', '#e0701c', '#f0b429'];

/** The player's stripes as a livery's: over the top from nose to tail, or along the sides low between the wheel arches. */
function striped(b: BodyShape, wheelZ: Range, { kind, color }: NonNullable<Decor['stripes']>): Pattern {
  const css = `#${color.toString(16).padStart(6, '0')}`;
  if (kind === 'single') return { bands: [], stripes: [{ color: css, x: 0, w: 0.36 }] };
  if (kind === 'double') return { bands: [], stripes: [-0.16, 0.16].map((x) => ({ color: css, x, w: 0.2 })) };
  const low = b.mainSponsorY?.[0] ?? b.bottom + 0.1;
  /** A band's edges, from metres over the lowest stripe's foot. */
  const edges = (y0: number, y1: number) => ({ top: (b.belt - low - y1) / (b.belt - b.bottom), bottom: (b.belt - low - y0) / (b.belt - b.bottom) });
  const [from, to] = [wheelZ[0] - b.archR[0] - 0.05, wheelZ[1] + b.archR[1] + 0.05].map((z) => (b.nose - z) / (b.nose - b.tail));
  if (kind === 'classic')
    return {
      bands: [0, 0.06].map((y) => ({ color: css, ...edges(y, y + 0.025), from, to })),
      stripes: ([[-0.24, 0.05], [0, 0.32], [0.24, 0.05]] as const).map(([x, w]) => ({ color: css, x, w })),
    };
  if (kind === 'historic') {
    // Over a strip along the side, which would hide what crosses it.
    const foot = b.stripTop === undefined ? 0 : b.stripTop + 0.015 - low;
    return {
      bands: SEVENTIES.map((color, i) => ({ color, ...edges(foot + 0.05 * i, foot + 0.05 * (i + 1)), from, to: 1, rise: 0.2 })),
      stripes: SEVENTIES.map((color, i) => ({ color, x: 0.12 * (i - 1), w: 0.12 })),
    };
  }
  return { bands: [{ color: css, ...edges(0, 0.1), from, to }] };
}

/** The textures in use, and how many cars use each. */
const cache = new Map<string, { tex: THREE.CanvasTexture; users: number }>();

/**
 * The canvas for one car, shared by the cars built alike while they exist. Each call is one more user, until
 * `releaseDecals`: a canvas and its copy on the GPU take about 25 MB, and the garage builds one per paint previewed.
 */
export function decalTexture(b: BodyShape, wheelZ: Range, paint: THREE.Color, number: string, sponsors: Sponsor[], livery?: Livery, stripes?: Decor['stripes'], doorPlate?: Decor['plate']): THREE.CanvasTexture {
  if (livery && !livery.large) sponsors = [livery.sponsor, ...sponsors];
  const key = JSON.stringify([b, wheelZ, paint.getHex(), number, sponsors, livery, stripes, doorPlate]);
  const hit = cache.get(key);
  if (hit) {
    hit.users++;
    return hit.tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  // Paint colour everywhere: the shader sees the decal where the canvas differs from the paint, so the edges
  // don't get dark fringes from transparent pixels when the texture is scaled down.
  const paintHex = `#${paint.getHexString(THREE.SRGBColorSpace)}`;
  ctx.fillStyle = paintHex;
  ctx.fillRect(0, 0, W, H);

  const { nose, tail, belt, bottom, screen, backlight, archY, archR } = b;

  const box = (cx: number, cy: number, w: number, h: number, fill: string, r = 0.02) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(cx - (w * S) / 2, cy - (h * S) / 2, w * S, h * S, r * S);
    ctx.fill();
  };
  /** Text centred at (cx, cy), as large as fits in w × h metres. */
  const text = (cx: number, cy: number, s: string, w: number, h: number, fill: string, italic = true) => {
    let size = h * S;
    ctx.font = `${italic ? 'italic ' : ''}900 ${size}px ${FONT}`;
    const width = ctx.measureText(s).width;
    if (width > w * S) size *= (w * S) / width;
    ctx.font = `${italic ? 'italic ' : ''}900 ${size}px ${FONT}`;
    ctx.fillStyle = fill;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s, cx, cy + size * 0.05);
  };
  /** Number plate: white with a band at the top, blue unless `own` says otherwise, and a black number. */
  /** Where the number plates and a main sponsor's name are, for tests/decalFit.test.ts. */
  const plates: { at: [number, number][]; w: number; h: number }[] = [];
  const plate = (cx: number, cy: number, w: number, h: number, own?: Decor['plate']) => {
    plates.push({ at: [[cx, cy]], w, h });
    const colour = own ? `#${own.color.toString(16).padStart(6, '0')}` : '#1d4f91';
    box(cx, cy, w, h, '#f4f4f0');
    const band = h * 0.24;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.roundRect(cx - (w * S) / 2, cy - (h * S) / 2, w * S, band * S, [0.02 * S, 0.02 * S, 0, 0]);
    ctx.fill();
    text(cx, cy - ((h - band) * S) / 2, own?.text.toUpperCase() ?? 'RALLY', w * (own ? 0.94 : 0.8), band * 0.75, own && contrast(1, luminance(colour)) < 3 ? '#141414' : '#f4f4f0');
    text(cx, cy + (band * S) / 2, number, w * 0.85, (h - band) * 0.85, '#141414', false);
  };

  /** Fills a livery's shape; `place` puts metres on the canvas. */
  const fill = (shape: LiveryShape, at: [number, number][], place: (u: number, v: number) => [number, number]) => {
    ctx.fillStyle = shape.color;
    for (const line of outlines(shape, at)) {
      ctx.beginPath();
      for (const [u, v] of line) ctx.lineTo(...place(u, v));
      ctx.fill();
    }
  };
  const pattern: Pattern | undefined = livery ?? (stripes && striped(b, wheelZ, stripes));
  if (pattern) {
    // Bands on each side row, from nose to tail; the left side has the nose at the canvas' left edge, the right side at the far end.
    const len = (nose - tail) * S;
    for (const row of [0, ROW]) {
      // Canvas x at a fraction of the length from the nose; the ends reach past the bumpers.
      const x = (f: number) => {
        const d = f * len + (f <= 0 ? -M : f >= 1 ? M : 0);
        return row ? M + len - d : M + d;
      };
      const y = (f: number) => row + M + f * (belt - bottom) * S;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, row, W, ROW);
      ctx.clip();
      for (const { color, top, bottom: low, from = 0, to = 1, rise = 0, flare = 0, bend = 0 } of pattern.bands) {
        const [x0, x1, xm] = [x(from), x(to), x((from + to) / 2)];
        const [t1, b1] = [top - rise - flare, low - rise];
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(x0, y(top));
        ctx.quadraticCurveTo(xm, y((top + t1) / 2 + 2 * bend), x1, y(t1));
        ctx.lineTo(x1, y(b1));
        ctx.quadraticCurveTo(xm, y((low + b1) / 2 + 2 * bend), x0, y(low));
        ctx.fill();
      }
      // Crescents: the cut circle is clipped away (even-odd against the whole row), then the moon's circle filled.
      const cx = (z: number) => (row ? M + (z - tail) * S : M + (nose - z) * S);
      const cy = (yc: number) => row + M + (belt - yc) * S;
      for (const { color, z, y: yc, r, cut } of pattern.moons ?? []) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, row, W, ROW);
        ctx.arc(cx(cut[0]), cy(cut[1]), cut[2] * S, 0, 2 * Math.PI);
        ctx.clip('evenodd');
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx(z), cy(yc), r * S, 0, 2 * Math.PI);
        ctx.fill();
        ctx.restore();
      }
      for (const shape of pattern.sides ?? [])
        fill(shape, shape.at.map(([f, d]) => [f * (nose - tail), d * (belt - bottom)]), (u, v) => [row ? M + len - u * S : M + u * S, row + M + v * S]);
      ctx.restore();
    }
    // Stripes over the top fields; the boot lid and roof are drawn mirrored (read from behind).
    for (const st of pattern.stripes ?? [])
      for (const [cx, dir] of st.hoodOnly ? ([[HOOD_X, 1]] as const) : ([[HOOD_X, 1], [TRUNK_X, -1], [ROOF_X, -1]] as const)) {
        ctx.fillStyle = st.color;
        ctx.fillRect(cx + (dir * st.x - st.w / 2) * S, TOPS, st.w * S, H - TOPS);
      }
    for (const [cx, dir, from] of [[HOOD_X, 1, screen[0]], [TRUNK_X, -1, backlight[0]], [ROOF_X, -1, screen[1]]] as const) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - TRUNK_X + 4, TOPS, 2 * TRUNK_X - 8, H - TOPS);
      ctx.clip();
      for (const shape of pattern.tops ?? [])
        fill(shape, shape.at.map(([f, side]) => [f * (nose - tail), side * b.halfX]), (u, v) => [cx + dir * v * S, TOPS + dir * (nose - u - from) * S]);
      ctx.restore();
    }
  }

  /** A field: the canvas centre (x) and top edge (y) for each place it is drawn, and its size in metres. */
  /** `slope` (dy/dz) tilts a side field's rows along the car: its `at` is then the left side's place, then the right's. */
  type Area = { at: [number, number][]; w: number; h: number; rowH: number; slope?: number };
  /** A sponsor field keeps clear of a moulding; the start number does not. */
  const sideArea = (z0: number, z1: number, y0: number, y1: number, plate = false): Area => {
    const m = b.moulding;
    if (m && !plate && y0 < m[1] && y1 > m[0]) [y0, y1] = m[0] - y0 >= y1 - m[1] ? [y0, m[0] - 0.01] : [m[1] + 0.01, y1];
    for (const { z, y } of plate ? [] : (b.clearOf ?? []))
      if (z0 < z[1] && z1 > z[0] && y0 < y[1] && y1 > y[0]) {
        const parts = [[z0, z1, y0, y[0] - 0.01], [z0, z1, y[1] + 0.01, y1], [z0, z[0] - 0.01, y0, y1], [z[1] + 0.01, z1, y0, y1]] as const;
        // The largest part with room for a row; without one the field is left empty.
        const room = ([za, zb, ya, yb]: (typeof parts)[number]) => (zb - za >= 0.25 && yb - ya >= 0.075 ? (zb - za) * (yb - ya) : 0);
        const best = parts.reduce((a, c) => (room(c) > room(a) ? c : a));
        [z0, z1, y0, y1] = room(best) ? best : [z0, z1, y0, y0];
      }
    const z = (z0 + z1) / 2;
    const top = M + (belt - y1) * S;
    return { at: [[M + (nose - z) * S, top], [M + (z - tail) * S, ROW + top]], w: z1 - z0, h: y1 - y0, rowH: 0.075 };
  };
  // The top surfaces in z: the hood has its far edge towards the windscreen, the boot lid and roof towards the front.
  const hoodArea = (z0: number, z1: number, half = b.halfX - 0.14): Area => ({ at: [[HOOD_X, TOPS + (z0 - screen[0]) * S]], w: 2 * half, h: z1 - z0, rowH: 0.1 });
  const trunkArea = (z0: number, z1: number): Area => ({ at: [[TRUNK_X, TOPS + (backlight[0] - z1) * S]], w: 2 * (b.halfX - 0.14), h: z1 - z0, rowH: 0.1 });
  const tailArea = ([y0, y1]: Range, half: number, x = 0): Area => ({ at: [[TRUNK_X - x * S, TAIL_Y0 - y1 * S]], w: 2 * half, h: y1 - y0, rowH: Math.min(0.1, y1 - y0) });
  // The tail panel's field, or one on each side of a lock in its middle.
  const tp = b.tailPanel;
  const tailPanels = !tp ? [] : tp.lockHalfX === undefined ? [tailArea(tp.y, tp.halfX)] : [1, -1].map((s) => tailArea(tp.y, (tp.halfX - tp.lockHalfX!) / 2, (s * (tp.halfX + tp.lockHalfX!)) / 2));
  const roofHalf = b.cabinHalfX * 0.83 - 0.09;
  const roofArea = (z0: number, z1: number): Area => ({ at: [[ROOF_X, TOPS + (screen[1] - z1) * S]], w: 2 * roofHalf, h: z1 - z0, rowH: 0.12 });
  const center = (a: Area, draw: (cx: number, cy: number) => void) => a.at.forEach(([cx, top]) => draw(cx, top + (a.h * S) / 2));

  // Start numbers on the front doors, hood and roof.
  const door = { z: b.doorNumberZ ?? (screen[0] + b.doorSeams[0]!) / 2, y0: b.doorNumberY?.[0] ?? belt - 0.38, y1: b.doorNumberY?.[1] ?? belt - 0.04, w: 0.52 };
  center(sideArea(door.z - door.w / 2, door.z + door.w / 2, door.y0, door.y1, true), (cx, cy) => plate(cx, cy, door.w, door.y1 - door.y0, doorPlate));
  // With a raised air intake on the hood, the number goes in front of the intake and sponsors behind it. Where the
  // intake leaves no room in front for the plate, the two swap.
  const scoop = b.hoodScoopZ;
  const behind = scoop !== undefined && nose - 0.14 - scoop[1] < 0.36;
  const hoodStart = b.hoodSponsorZ ?? (screen[0] + 0.08);
  const hoodPlate = !scoop ? screen[0] + (nose - screen[0]) / 2 + 0.05 : behind ? (hoodStart + scoop[0]) / 2 : (scoop[1] + nose - 0.14) / 2;
  // Leave a margin at each grille when the number sits between two vents.
  const height = behind ? Math.min(0.36, scoop[0] - hoodStart - 0.06) : 0.36;
  center(hoodArea(hoodPlate - height / 2, hoodPlate + height / 2), (cx, cy) => plate(cx, cy, 0.62, height));
  const roofZ: Range = [(backlight[1] + screen[1]) / 2 - 0.42 * (screen[1] - backlight[1]), (backlight[1] + screen[1]) / 2 + 0.42 * (screen[1] - backlight[1])];
  const roofPlate = Math.min(0.62, 2 * roofHalf);
  center(roofArea(roofZ[0], roofZ[0] + 0.42), (cx, cy) => plate(cx, cy, roofPlate, 0.42));

  // Sponsors are stacked in rows in the fields around the number plates; fields ordered by how visible they are.
  const GAP = 0.022;
  const rearArch = wheelZ[1] + archR[1] + 0.04;
  const strip = b.stripTop;
  const hoodBack = behind ? hoodArea(0, 0) : scoop ? hoodArea(b.hoodSponsorZ ?? (screen[0] + scoop[0]) / 2 - 0.18, (screen[0] + scoop[0]) / 2 + 0.18) : hoodArea(b.hoodSponsorZ ?? screen[0] + 0.08, hoodPlate - 0.21, b.hoodBackHalfX);
  const hoodFront = hoodArea(behind ? scoop[1] + 0.02 : hoodPlate + 0.21, nose - 0.14, b.hoodFrontHalfX);
  // The front fender's field, level, or with its rows parallel under a sloping top edge: as far under the edge as the
  // arch allows, which a row tilted away from it clears higher up the car than at its own middle. On a shallow fender
  // the row is made lower to fit, down to 45 mm, rather than left out.
  const frontFender = (z0: number, z1: number): Area => {
    const low = archY + archR[0] + 0.04;
    if (!b.fenderTop) return sideArea(z0, z1, low, belt - 0.03);
    const [[za, ya], [zb, yb]] = b.fenderTop;
    const slope = (yb - ya) / (zb - za);
    const mid = (z0 + z1) / 2;
    const area = sideArea(z0, z1, low + slope * (mid - wheelZ[0]), Math.min(belt - 0.03, ya + slope * (mid - za) - 0.012));
    return { ...area, rowH: Math.max(0.045, Math.min(area.rowH, area.h)), slope };
  };
  // A main sponsor's name between the wheel arches, under the start number (and the strip along the side); the small
  // fields there then start over it.
  const archEnd = wheelZ[0] - archR[0] - 0.04;
  const name = livery?.large ? sideArea(rearArch, archEnd, ...(b.mainSponsorY ?? ([bottom + 0.05, Math.min(door.y0 - 0.03, (strip ?? belt) - 0.05)] as const))) : undefined;
  const nameTop = name && belt - (name.at[0]![1] - M) / S;
  const low = nameTop === undefined ? bottom + 0.2 : nameTop + 0.02;
  if (name) center(name, (cx, cy) => (plates.push({ at: [[cx, cy]], w: name.w * 0.9, h: name.h }), ctx.save(), ctx.translate(cx, cy), drawLogo(ctx, livery!.sponsor, name.w * S * 0.9, name.h * S), ctx.restore()));
  // Ahead of the door number up to the front wheel arch, under the front fender's field where it reaches it. Without a
  // strip along the side it takes the place of the boot lid's (or of the low ones behind the rear arch), where it fits.
  const numberFront = sideArea(door.z + door.w / 2 + 0.05, archEnd, low, archEnd > screen[0] + 0.06 ? Math.min(belt - 0.03, archY + archR[0] + 0.04 - GAP) : belt - 0.03);
  const front = strip === undefined && numberFront.w >= 0.25 && numberFront.h >= numberFront.rowH ? (b.numberFrontFor ?? 'lid') : undefined;
  const sides = [
    frontFender(screen[0] + 0.06, b.fenderSponsorZ ?? nose - 0.16), // front fender
    ...(b.rearDoorY ? [sideArea(rearArch, b.doorSeams[0]! - 0.03, ...b.rearDoorY)] : []),
    // Between the rear wheel arch and the door number; with a strip along the side, above it between the front wheel
    // arch and the number and on the rear fender between the door and the rear arch.
    ...(strip !== undefined
      ? [sideArea(door.z + door.w / 2 + 0.05, wheelZ[0] - archR[0] - 0.04, strip, belt - 0.03), sideArea(rearArch, b.doorSeams.at(-1)! - 0.03, strip, belt - 0.03)]
      : [sideArea(rearArch, door.z - door.w / 2 - 0.05, low, belt - 0.03)]),
    sideArea(b.rearFenderSponsorZ ?? tail + 0.22, rearArch, archY + archR[1] + 0.04, belt - 0.03), // rear fender
    ...(front ? [numberFront] : []),
    sideArea(door.z - door.w / 2, door.z + door.w / 2, strip ?? low, door.y0 - 0.02), // below the door number
    ...(b.underStrip && !name ? [sideArea(b.doorSeams.at(-1)! + 0.03, b.doorSeams[0]! - 0.03, ...b.underStrip)] : []), // along the door under the strip
  ];
  const rearBumper = b.rearBumper && tailArea(b.rearBumper.y, b.rearBumper.halfX);
  const bumpers = [
    ...(rearBumper ? [rearBumper] : []),
    // Low on the bumpers' sides, where a rally car has its tyre and lamp makers: in front of the front wheel arch and
    // behind the rear one, up to half the arch's radius over its middle, where the arch has curved away from them.
    sideArea(wheelZ[0] + archR[0] + 0.04, nose - 0.26, bottom + 0.1, archY + archR[0] / 2),
    ...(front === 'lowRear' ? [] : [sideArea(b.lowRearSponsorZ ?? tail + 0.26, wheelZ[1] - archR[1] - 0.04, b.lowRearSponsorY ?? bottom + 0.1, archY + archR[1] / 2)]),
  ];
  const hood = scoop ? [hoodFront, hoodBack] : [hoodBack, hoodFront];
  const rest = [
    roofArea(roofZ[0] + 0.48, roofZ[1]), // roof in front of the number
    ...(front === 'lid' || b.lidUnderWing ? [] : [trunkArea(tail + 0.12, backlight[0] - 0.06)]),
    ...tailPanels, // tail, under the number plate
  ];
  type Slot = { area: Area; at: [number, number][]; w: number; h: number; slope?: number };
  // Fill each group before moving on, spreading the first row across its fields.
  const slots: Slot[] = [];
  // No field needs more than a third of a full car's logos. Leave the first
  // three rows available even with only a few sponsors to fill the sides first.
  const limit = Math.max(3, Math.floor(sponsors.length / 3));
  const groups = [sides, hood, bumpers, rest];
  for (const areas of groups) {
    const rows = areas.map((a): Slot[] => {
      const n = a.w < 0.25 ? 0 : Math.floor((a.h + GAP) / (a.rowH + GAP));
      // Start at the number on the hood and work outwards. Keep the margins around a scoop.
      const margin = !scoop && hood.includes(a) ? 0 : (a.h - n * a.rowH - (n - 1) * GAP) / 2;
      const first = margin + a.rowH / 2;
      return Array.from({ length: n }, (_, i) => {
        const offset = first + i * (a.rowH + GAP);
        const y = a === hoodBack ? a.h - offset : offset;
        return { area: a, at: a.at.map(([cx, top]) => [cx, top + y * S]), w: a.w, h: a.rowH, slope: a.slope };
      });
    });
    for (let i = 0; i < limit && rows.some((r) => r.length > i); i++) rows.forEach((r) => r[i] && slots.push(r[i]));
  }
  // Share level rows when the car fills up, leaving room outside the two busiest
  // fields for third copies. Prefer the row whose new columns will be widest.
  const columns = slots.map(() => 1);
  const width = (row: Slot, count: number) => (row.w + GAP) / count - GAP;
  for (let count = slots.length; count < sponsors.length; count++) {
    let best = -1;
    let bestWidth = 0;
    for (const [i, row] of slots.entries()) {
      const nextWidth = width(row, columns[i]! + 1);
      if (row.slope || nextWidth < 0.24) continue;
      const used = slots.reduce((n, s, j) => n + (s.area === row.area ? columns[j]! : 0), 0);
      if (used < limit && nextWidth > bestWidth) {
        best = i;
        bestWidth = nextWidth;
      }
    }
    if (best < 0) break;
    columns[best]!++;
  }
  for (let i = slots.length - 1; i >= 0; i--) {
    const n = columns[i]!;
    if (n === 1) continue;
    const row = slots[i]!;
    const w = width(row, n);
    slots.splice(i, 1, ...Array.from({ length: n }, (_, j): Slot => {
      const offset = (j - (n - 1) / 2) * (w + GAP) * S;
      return { ...row, w, at: row.at.map(([cx, cy], k) => [cx + (k ? -offset : offset), cy]) };
    }));
  }
  // Bumper corners face sideways, just like the doors. Only the back face gives a rear view.
  const view = (a: Area) => a.at.length === 2 ? 'side' : a === rearBumper || tailPanels.includes(a) ? 'rear' : 'top';
  // Career deals list every sponsor once before the extra copies.
  const logos = sponsors.slice(0, slots.length);
  const first = logos.map((sp) => logos.findIndex((other) => other.name === sp.name));
  first.forEach((original, i) => {
    if (original === i) return;
    const tried = new Set<number>();
    function takeSlot(id: number): Slot | undefined {
      if (tried.has(id)) return;
      tried.add(id);
      const previous = slots.slice(0, i).filter((_, j) => first[j] === id).map((s) => s.area);
      const available = slots.slice(i).filter((slot) => !previous.includes(slot.area));
      const otherViews = available.filter((slot) => !previous.some((a) => view(a) === view(slot.area)));
      const next = otherViews.find((slot) => slot.area === rearBumper) ?? otherViews[0] ?? available[0];
      if (next) return slots.splice(slots.indexOf(next), 1)[0];

      // On a full car a trade may require moving another logo first. Try the
      // last copies first so the original placements change only as a last resort.
      for (let j = i - 1; j >= 0; j--) {
        const offered = slots[j]!;
        if (previous.includes(offered.area)) continue;
        const replacement = takeSlot(first[j]!);
        if (replacement) {
          slots[j] = replacement;
          return offered;
        }
      }
    }
    const next = takeSlot(original);
    if (next) slots.splice(i, 0, next);
  });
  logos.forEach((sp, i) => {
    const s = slots[i]!;
    s.at.forEach(([cx, cy], k) => {
      // The player's stripes break off for a logo without a plate: it is lettered to show on the paint.
      if (stripes && !livery && !sp.bg) box(cx, cy, s.w, s.h + GAP, paintHex, 0);
      // A tilted row turns about its middle: on the left side's row the nose is to the left, on the right's to the right.
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.slope ? (k ? -1 : 1) * Math.atan(s.slope) : 0);
      drawLogo(ctx, onPaint(sp, paintHex), s.w * S, s.h * S);
      ctx.restore();
    });
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.anisotropy = 8;
  tex.userData.key = key;
  Object.assign(tex.userData, { slots: slots.slice(0, sponsors.length), plates }); // for tests/decalFit.test.ts
  cache.set(key, { tex, users: 1 });
  return tex;
}

/** One user fewer of a texture from `decalTexture`; the last one frees it. */
export function releaseDecals(tex: THREE.Texture) {
  const entry = cache.get(tex.userData.key as string);
  if (!entry || --entry.users > 0) return;
  cache.delete(tex.userData.key as string);
  tex.dispose();
}

/** The relative luminance of a colour '#rrggbb'. */
function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** A logo without a plate of its own is lettered in white or black, as on a real car, where its colour would vanish in the paint. */
function onPaint(sp: Sponsor, paint: string): Sponsor {
  const p = luminance(paint);
  if (sp.bg || contrast(luminance(sp.fg), p) >= 3) return sp;
  return { ...sp, fg: contrast(1, p) >= contrast(luminance('#1b1b1b'), p) ? '#ffffff' : '#1b1b1b' };
}

/** Where the canvas has the paint colour, what lies underneath shows through (mouldings, seams). */
function over(under: THREE.Node<'color'>, tex: THREE.Texture, uv: THREE.Node<'vec2'>, mask: THREE.Node<'bool'>, paint: THREE.Color, t = detailTexture(tex, uv)) {
  const a = smoothstep(0.01, 0.06, t.rgb.sub(vec3(paint.r, paint.g, paint.b)).length()).mul(select(mask, float(1), float(0)));
  return color(mix(under, t.rgb, a));
}

/** Body decals: the sides, hood and boot lid. `p` is the panels' rest position, `side` the sides' mask. */
export function bodyDecals(under: THREE.Node<'color'>, p: THREE.Node<'vec3'>, side: THREE.Node<'bool'>, b: BodyShape, tex: THREE.Texture, paint: THREE.Color) {
  const left = p.x.greaterThan(0);
  // On the Sora's broad front wing the top of a side decal wraps inwards.
  // Include distance across the shelf so the lettering keeps its proportions.
  const sideHeight = b === soraRally
    ? p.y.add(float(0.905).sub(abs(p.x)).max(0).mul(0.78)
      .mul(smoothstep(0.74, 0.815, abs(p.x))).mul(smoothstep(0.22, 0.32, p.y))
      .mul(float(1).sub(smoothstep(0.35, 0.405, p.y))).mul(smoothstep(0.8, 1.01, p.z))
      .mul(float(1).sub(smoothstep(1.38, 1.62, p.z))))
    : p.y;
  const sideUv = vec2(
    select(left, p.z.negate().add(b.nose), p.z.sub(b.tail)).mul(S).add(M).div(W),
    select(left, float(0), float(ROW)).add(M).add(sideHeight.negate().add(b.belt).mul(S)).div(H),
  );
  const front = p.z.greaterThan(b.screen[0]);
  const hoodUv = vec2(p.x.mul(S).add(HOOD_X).div(W), p.z.sub(b.screen[0]).mul(S).add(TOPS).div(H));
  const trunkUv = vec2(p.x.mul(-S).add(TRUNK_X).div(W), p.z.negate().add(b.backlight[0]).mul(S).add(TOPS).div(H));
  // The front and rear end land at the edge of the hood and boot lid fields, where the canvas is paint.
  const lid = p.y.greaterThan(b.belt - 0.2).and(front.or(p.z.lessThan(b.backlight[0])));
  // The rear fields, each how far in from the tail it may lie: a bumper's face, or an apron under it, lies further in.
  const rear = [b.tailPanel && ([b.tailPanel, 0.15] as const), b.rearBumper && ([b.rearBumper, 0.3] as const)].filter((f) => !!f);
  // Keep the jump between the side and boot atlas fields out of the
  // mip level calculation where the Sora bumper wraps around the corner.
  if (b === soraRally && !rear.length) {
    const top = select(front, hoodUv, trunkUv);
    const uv = select(side, sideUv, top);
    const sample = texture(tex, uv).grad(select(side, dFdx(sideUv), dFdx(top)), select(side, dFdy(sideUv), dFdy(top)));
    return over(under, tex, uv, side.or(lid), paint, sample);
  }
  if (!rear.length) return over(under, tex, select(side, sideUv, select(front, hoodUv, trunkUv)), side.or(lid), paint);
  // Only the fields themselves: the boot lid's stripes run on down its column of the canvas.
  const tail = rear
    .map(([f, depth]) => p.z.lessThan(b.tail + depth).and(abs(p.x).lessThan(f.halfX)).and(p.y.greaterThan(f.y[0])).and(p.y.lessThan(f.y[1])))
    .reduce((a, c) => a.or(c));
  const tailUv = vec2(p.x.mul(-S).add(TRUNK_X).div(W), p.y.mul(-S).add(TAIL_Y0).div(H));
  return over(under, tex, select(tail, tailUv, select(side, sideUv, select(front, hoodUv, trunkUv))), side.or(lid).or(tail), paint);
}

/** Roof decals, from the roof's x and z in car coordinates. */
export function roofDecals(under: THREE.Node<'color'>, x: THREE.Node<'float'>, z: THREE.Node<'float'>, roof: THREE.Node<'bool'>, b: BodyShape, tex: THREE.Texture, paint: THREE.Color) {
  const uv = vec2(x.mul(-S).add(ROOF_X).div(W), z.negate().add(b.screen[1]).mul(S).add(TOPS).div(H));
  return over(under, tex, uv, roof, paint);
}
