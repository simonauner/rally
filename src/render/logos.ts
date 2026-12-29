/**
 * The sponsors' logos. Each is a fictional maker's mark in the manner of the real makers of that kind of part or
 * business (an air filter maker's red lozenge, a brake maker's drilled disc, a Swedish damper maker's gold and blue,
 * a vermouth maker's ball and bar), but its own name and its own emblem. A logo is drawn from x = 0 rightwards in a box 100 high and returns its width;
 * `drawLogo` scales it into a decal's row.
 */
import { type Mark, signatures, kvarn, ljung, corbeau, drawWordmark } from './wordmarks';
import type { Sponsor } from '../physics/params';

type C = CanvasRenderingContext2D;
type MakerLayout = (emblem: () => void, mark: Mark) => number;
type LogoSpec = Sponsor & { layout?: MakerLayout };
type Logo = (c: C, sp: LogoSpec) => number;

const BLACK = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
const IMPACT = 'Impact, Haettenschweiler, "Arial Narrow", "Arial Black", sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const GEO = 'Futura, "Century Gothic", "Trebuchet MS", Arial, sans-serif';
const MONO = '"Courier New", Courier, monospace';
/** The usual forward lean of a racing wordmark. */
const SL = 0.22;
const TAU = 2 * Math.PI;

type Word = { face?: string; weight?: number; slant?: number; sx?: number; y?: number; stroke?: string; lw?: number };

/** Sets a font whose capitals are `cap` high, whatever the font that the face list falls back to. */
function setFont(c: C, cap: number, face: string, weight: number) {
  // The ascent is measured from the baseline in use: the decals' number plates leave it on 'middle'.
  c.textBaseline = 'alphabetic';
  c.font = `${weight} 100px ${face}`;
  const k = c.measureText('H').actualBoundingBoxAscent || 72;
  c.font = `${weight} ${(100 * cap) / k}px ${face}`;
}

function wordW(c: C, s: string, cap: number, o: Word = {}) {
  setFont(c, cap, o.face ?? BLACK, o.weight ?? 900);
  return c.measureText(s).width * (o.sx ?? 1) + (o.slant ?? 0) * cap;
}

/** `s` from x, its capitals `cap` high and centred on `y` (default 50), leaning by `slant`, widened by `sx`. Returns its right end. */
function word(c: C, s: string, x: number, cap: number, fill: string, o: Word = {}) {
  const w = wordW(c, s, cap, o);
  c.save();
  c.translate(x, (o.y ?? 50) + cap / 2);
  c.transform(1, 0, -(o.slant ?? 0), 1, 0, 0);
  c.scale(o.sx ?? 1, 1);
  c.textAlign = 'left';
  if (o.stroke) {
    c.lineJoin = 'round';
    c.lineWidth = o.lw ?? cap * 0.25;
    c.strokeStyle = o.stroke;
    c.strokeText(s, 0, 0);
  }
  c.fillStyle = fill;
  c.fillText(s, 0, 0);
  c.restore();
  return x + w;
}

function fill(c: C, color: string, path: () => void) {
  c.fillStyle = color;
  c.beginPath();
  path();
  c.fill();
}
function stroke(c: C, color: string, lw: number, path: () => void) {
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  path();
  c.stroke();
}
const pts = (c: C, p: number[]) => {
  for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
};
const box = (c: C, x: number, y: number, w: number, h: number, r: number | number[], color: string) => fill(c, color, () => c.roundRect(x, y, w, h, r));
const poly = (c: C, color: string, p: number[]) => fill(c, color, () => (pts(c, p), c.closePath()));
const line = (c: C, color: string, lw: number, p: number[]) => stroke(c, color, lw, () => pts(c, p));
const disc = (c: C, x: number, y: number, r: number, color: string) => fill(c, color, () => c.arc(x, y, r, 0, TAU));
const ring = (c: C, x: number, y: number, r: number, lw: number, color: string) => stroke(c, color, lw, () => c.arc(x, y, r, 0, TAU));
const oval = (c: C, x: number, y: number, rx: number, ry: number, rot: number, color: string) => fill(c, color, () => c.ellipse(x, y, rx, ry, rot, 0, TAU));

/** A cog of `n` teeth with a hole `hole` of its radius across, in the background colour `bg`. */
function gear(c: C, x: number, y: number, r: number, n: number, color: string, bg: string, hole = 0.32) {
  fill(c, color, () => {
    for (let i = 0; i < n * 4; i++) {
      const a = (i / (n * 4)) * TAU;
      const rr = i % 4 < 2 ? r : r * 0.8;
      c.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
    }
  });
  disc(c, x, y, r * hole, bg);
}

/** The plate behind a logo, `w` wide and 100 high. */
type Plate = (c: C, w: number, color: string) => void;
const rounded = (r: number): Plate => (c, w, color) => box(c, 0, 0, w, 100, r, color);
const slanted: Plate = (c, w, color) => poly(c, color, [22, 0, w, 0, w - 22, 100, 0, 100]);
const octagon: Plate = (c, w, color) => poly(c, color, [24, 0, w - 24, 0, w, 24, w, 76, w - 24, 100, 24, 100, 0, 76, 0, 24]);

/**
 * Whether the logo being drawn is stacked, its emblem over its name, for a panel too tall for the logo in a row. A
 * logo without a stacked form draws its row whatever this says.
 */
let stacked = false;

const markWidth = (mark: Mark, cap: number) => mark.width * cap / 50;

function teamMark(c: C, mark: Mark, x: number, y: number, cap: number, fg: string) {
  inset(c, x, y - cap / 2, cap / 50, () => drawWordmark(c, mark, fg));
}

function signedModel(c: C, fg: string, model: string, emblem: () => void, mark: Mark) {
  inset(c, 0, 0, 1, emblem);
  c.canvas.classList.add('signed');
  inset(c, 120, 4, 1, () => drawWordmark(c, mark, fg));
  const end = word(c, model, 120, 23, '#f2c430', { face: '"Barlow Condensed", sans-serif', weight: 600, y: 83 });
  return Math.max(120 + mark.width, end) + 4;
}

/** Draws `f`, made for a 100 × 100 box, `k` as large with its top left at (x, y). */
function inset(c: C, x: number, y: number, k: number, f: () => void) {
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  f();
  c.restore();
}

/** The common sticker: a plate round an icon (drawn in a 100 × 100 box) and the name after it, or under it when stacked. */
function badge(c: C, plate: Plate, bg: string, icon: ((c: C) => void) | null, s: string, cap: number, fg: string, o: Word = {}) {
  if (stacked && icon) {
    const t = wordW(c, s, 18, o);
    const w = Math.max(70, t) + 36;
    plate(c, w, bg);
    inset(c, w / 2 - 35, 4, 0.7, () => icon(c));
    word(c, s, (w - t) / 2, 18, fg, { ...o, y: 86 });
    return w;
  }
  const at = icon ? 120 : 24;
  const w = at + wordW(c, s, cap, o) + 26;
  plate(c, w, bg);
  if (icon) {
    c.save();
    c.translate(12, 0);
    icon(c);
    c.restore();
  }
  word(c, s, at, cap, fg, o);
  return w;
}

/** The name alone, as the decals were before the logos: on its colour if it has one. */
const plain: Logo = (c, { name, fg, bg }) => (bg ? badge(c, rounded(10), bg, null, name, 56, fg, { slant: SL }) : word(c, name, 0, 72, fg, { slant: SL }));

const LOGOS: Record<string, Logo> = {
  // A paint shop: a drop of paint with its shine.
  Kulörverket: (c, { fg, bg }) =>
    badge(c, rounded(18), bg!, (c) => {
      fill(c, fg, () => (c.moveTo(50, 8), c.bezierCurveTo(58, 30, 80, 44, 80, 64), c.arc(50, 64, 30, 0, Math.PI), c.bezierCurveTo(20, 44, 42, 30, 50, 8)));
      stroke(c, bg!, 6, () => c.arc(50, 64, 18, Math.PI / 2, Math.PI));
    }, 'KULÖRVERKET', 44, fg, { face: GEO, weight: 700 }),
  // A headlamp glass maker: a round lamp and its beams.
  Lyktglas: (c, { fg, bg }) =>
    badge(c, rounded(8), bg!, (c) => {
      fill(c, fg, () => (c.arc(38, 50, 30, Math.PI / 2, -Math.PI / 2), c.quadraticCurveTo(60, 50, 38, 80)));
      for (const y of [28, 50, 72]) line(c, fg, 7, [62, y, 92, y + (y - 50) * 0.35]);
    }, 'LYKTGLAS', 48, fg, { slant: SL }),
  // Air filter — the American cotton-filter maker's red lozenge with outlined white capitals.
  'Andas Filter': (c, { fg, bg = '#d0141c' }) => {
    const w = 34 + wordW(c, 'ANDAS', 54, { slant: SL }) + 10 + wordW(c, 'FILTER', 20, { slant: SL }) + 36;
    box(c, 0, 2, w, 96, 48, bg);
    stroke(c, fg, 4, () => c.roundRect(9, 11, w - 18, 78, 39));
    const x = word(c, 'ANDAS', 34, 54, fg, { slant: SL, stroke: '#1b1b1b', lw: 10 });
    word(c, 'FILTER', x + 10, 20, fg, { slant: SL, y: 67 });
    return w;
  },
  // Exhaust — the Slovenian maker's animal in a shield, wide capitals; here a bumblebee in a hexagon.
  BRUMM: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      stroke(c, fg, 5, () => pts(c, [50, 8, 87, 29, 87, 71, 50, 92, 13, 71, 13, 29, 50, 8]));
      oval(c, 40, 36, 14, 8, -0.5, fg);
      oval(c, 60, 36, 14, 8, 0.5, fg);
      c.save();
      fill(c, '#f2c21b', () => c.ellipse(50, 58, 20, 15, 0, 0, TAU));
      c.clip();
      for (const x of [44, 54]) box(c, x, 40, 5, 36, 0, bg);
      c.restore();
    }, 'BRUMM', 46, fg, { sx: 1.3 }),
  // Race catalyst — a German emission-parts maker's plain yellow sticker; a cat's head for the catalyst.
  Kattvik: (c, { fg, bg = '#f2d22e' }) =>
    badge(c, rounded(12), bg, (c) => {
      poly(c, fg, [24, 46, 28, 10, 48, 34, 52, 34, 72, 10, 76, 46]);
      disc(c, 50, 58, 28, fg);
      oval(c, 39, 55, 4, 8, 0, bg);
      oval(c, 61, 55, 4, 8, 0, bg);
    }, 'Kattvik', 52, fg),
  // Headers — the British exhaust maker's italic name with speed lines; four header pipes merging into one.
  Rörkröken: (c, { fg, bg = '#e8902a' }) =>
    badge(c, slanted, bg, (c) => {
      for (const y of [18, 38, 58, 78]) stroke(c, fg, 7, () => (c.moveTo(14, y), c.quadraticCurveTo(52, y, 64, 50), c.lineTo(92, 50)));
    }, 'Rörkröken', 50, fg, { slant: SL }),
  // Cams — the British cam grinders' bold black stickers; a crown whose points are cam lobes.
  KAMKUNGEN: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      const gold = '#f2c21b';
      for (const [x, y, rx, ry] of [[22, 50, 10, 18], [50, 40, 12, 26], [78, 50, 10, 18]]) {
        oval(c, x, y, rx, ry, 0, gold);
        disc(c, x, y + ry * 0.35, 3.5, bg);
      }
      box(c, 10, 66, 80, 16, 3, gold);
    }, 'KAMKUNGEN', 48, fg),
  // Pistons — the German piston maker's upright blue capitals; a piston in place of the O.
  Kolvex: (c, { fg, bg = '#ffffff' }) => {
    const o = { face: GEO, weight: 700 };
    const k = wordW(c, 'K', 58, o);
    const w = 22 + k + 6 + 42 + 6 + wordW(c, 'LVEX', 58, o) + 22;
    box(c, 0, 0, w, 100, 6, bg);
    const x = word(c, 'K', 22, 58, fg, o) + 6;
    box(c, x, 21, 42, 58, [12, 12, 3, 3], fg);
    for (const y of [29, 38]) box(c, x, y, 42, 4, 0, bg);
    disc(c, x + 21, 60, 7, bg);
    word(c, 'LVEX', x + 48, 58, fg, o);
    return w;
  },
  // Gearbox — the British racing-gearbox makers' plain dark plates; two gears in mesh.
  VäxelVerket: (c, { fg, bg = '#2f7d4f' }) =>
    badge(c, rounded(8), bg, (c) => {
      gear(c, 38, 42, 32, 10, fg, bg);
      gear(c, 74, 70, 22, 8, fg, bg);
    }, 'VäxelVerket', 50, fg, { slant: SL }),
  // Limited-slip differential — the British diff maker's black name over a red bar.
  Spärrbolaget: (c, { fg }) => {
    const w = wordW(c, 'Spärrbolaget', 52, { slant: SL });
    word(c, 'Spärrbolaget', 0, 52, fg, { slant: SL, y: 40 });
    poly(c, '#d0141c', [10, 76, w + 4, 76, w - 2, 92, 4, 92]);
    return w + 4;
  },
  // Brake pads — the British pad makers' red plates; a stop sign's octagon.
  STOPPA: (c, { fg, bg = '#d0141c' }) => {
    const w = 48 + wordW(c, 'STOPPA', 54) + 48;
    octagon(c, w, bg);
    stroke(c, fg, 4, () => pts(c, [28, 8, w - 28, 8, w - 8, 28, w - 8, 72, w - 28, 92, 28, 92, 8, 72, 8, 28, 28, 8]));
    word(c, 'STOPPA', 48, 54, fg);
    return w;
  },
  // Drilled discs — the Italian brake maker's red lower-case name; a drilled disc.
  'Hålsta Broms': (c, { fg, bg = '#ffffff' }) => {
    const red = '#c8102e';
    const a = wordW(c, 'hålsta', 54, { slant: SL });
    const w = 120 + a + 12 + wordW(c, 'BROMS', 22) + 26;
    box(c, 0, 0, w, 100, 6, bg);
    disc(c, 54, 50, 40, red);
    disc(c, 54, 50, 15, bg);
    for (let i = 0; i < 12; i++) disc(c, 54 + 28 * Math.cos((i * TAU) / 12), 50 + 28 * Math.sin((i * TAU) / 12), 4, bg);
    const x = word(c, 'hålsta', 120, 54, red, { slant: SL });
    word(c, 'BROMS', x + 12, 22, fg, { y: 66 });
    return w;
  },
  // Big discs — the British caliper maker's black and red racing sticker; a slotted disc.
  Skivgården: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      disc(c, 50, 50, 40, fg);
      disc(c, 50, 50, 15, bg);
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        stroke(c, bg, 4, () => c.arc(50 + 27 * Math.cos(a), 50 + 27 * Math.sin(a), 12, a + 1.2, a + 2.4));
      }
      disc(c, 50, 50, 6, '#d0141c');
    }, 'Skivgården', 50, fg, { slant: SL }),
  // Dampers — the Swedish damper maker's gold and blue, its umlaut made much of.
  DÄMPA: (c, { fg, bg = '#f2c21b' }) => {
    const o = { sx: 1.35 };
    const w = 30 + wordW(c, 'DÄMPA', 48, o) + 30;
    box(c, 0, 0, w, 100, 4, bg);
    box(c, 0, 88, w, 12, [0, 0, 4, 4], fg);
    word(c, 'DÄMPA', 30, 48, fg, { ...o, y: 52 });
    return w;
  },
  // Springs — the German spring maker's red coils; a coil spring.
  Fjädra: (c, { fg, bg = '#e8902a' }) =>
    badge(c, slanted, bg, (c) => {
      for (let i = 0; i < 6; i++) stroke(c, fg, 6, () => c.ellipse(52, 16 + i * 13.5, 26, 6, -0.18, 0, TAU));
    }, 'Fjädra', 54, fg, { slant: SL }),
  // Anti-roll bars — the Australian bar maker's slanted blue plate; the bar seen from above.
  Stagab: (c, { fg, bg = '#1d3f7a' }) =>
    badge(c, slanted, bg, (c) => {
      line(c, fg, 10, [16, 76, 28, 32, 76, 32, 88, 76]);
      for (const x of [36, 68]) box(c, x - 6, 24, 12, 16, 2, fg);
    }, 'Stagab', 54, fg, { slant: SL }),
  // Rally tyres — the Italian tyre maker's stretched first letter, its top running over the whole name.
  NORDGREPP: (c, { fg, bg = '#1b1b1b' }) => {
    const t = wordW(c, 'NORDGREPP', 48, { sx: 1.05 });
    const w = 30 + t + 30;
    box(c, 0, 0, w, 100, 4, bg);
    word(c, 'NORDGREPP', 30, 48, fg, { sx: 1.05, y: 60 });
    box(c, 30, 14, t - 6, 10, [5, 5, 5, 0], fg);
    return w;
  },
  // Wastegate — the American turbo-valve makers' purple anodising; a poppet valve.
  Ventilen: (c, { fg, bg = '#6a2fa0' }) =>
    badge(c, rounded(8), bg, (c) => {
      line(c, fg, 9, [50, 12, 50, 70]);
      poly(c, fg, [32, 70, 68, 70, 84, 86, 16, 86]);
      box(c, 40, 22, 20, 6, 2, fg);
    }, 'Ventilen', 54, fg),
  // Turbo hoses — the British silicone-hose maker's blue italic name; a hose with its clips.
  Slangbolaget: (c, { fg, bg = '#ffffff' }) =>
    badge(c, rounded(8), bg, (c) => {
      stroke(c, fg, 16, () => (c.moveTo(14, 26), c.bezierCurveTo(80, 10, 20, 90, 86, 74)));
      for (const [x, y] of [[22, 24], [78, 76]]) box(c, x - 4, y - 14, 8, 28, 2, '#1b1b1b');
    }, 'Slangbolaget', 50, fg, { slant: SL }),
  // Blow-off valve — the Japanese tuners' bold capitals on a bright sticker; the valve's hiss.
  Pysventilen: (c, { fg, bg = '#7fd0e8' }) =>
    badge(c, rounded(10), bg, (c) => {
      disc(c, 26, 50, 14, fg);
      for (const r of [26, 40, 54]) stroke(c, fg, 6, () => c.arc(26, 50, r, -0.7, 0.7));
    }, 'Pysventilen', 50, fg, { slant: SL }),
  // Flywheel — the German clutch maker's plain capitals; a toothed flywheel with its bolts.
  Svänga: (c, { fg, bg = '#f2d22e' }) =>
    badge(c, rounded(10), bg, (c) => {
      gear(c, 50, 50, 40, 22, fg, bg, 0.62);
      disc(c, 50, 50, 14, fg);
      for (let i = 0; i < 6; i++) disc(c, 50 + 20 * Math.cos((i * TAU) / 6), 50 + 20 * Math.sin((i * TAU) / 6), 3.5, fg);
    }, 'Svänga', 54, fg),
  // Big-block engine — the engine builders' plain stickers; a house whose windows are cylinders.
  Blockhuset: (c, { fg, bg = '#2f7d4f' }) =>
    badge(c, rounded(8), bg, (c) => {
      poly(c, fg, [50, 8, 90, 40, 90, 90, 10, 90, 10, 40]);
      for (const [x, y] of [[34, 52], [66, 52], [34, 76], [66, 76]]) disc(c, x, y, 9, bg);
    }, 'Blockhuset', 50, fg),
  // Intercooler — the cooling makers' blue on white; a core with its fins and end tanks.
  Kylarn: (c, { fg, bg = '#ffffff' }) =>
    badge(c, rounded(8), bg, (c) => {
      box(c, 8, 18, 84, 64, 6, fg);
      for (let x = 22; x <= 78; x += 8) box(c, x, 26, 3, 48, 0, bg);
    }, 'Kylarn', 54, fg, { slant: SL }),
  // Carburettors — the Italian carburettor maker's red name in its oval ring.
  Förgasarn: (c, { fg, bg = '#ffffff' }) => {
    const o = { face: SERIF, weight: 700, slant: SL };
    const t = wordW(c, 'Förgasarn', 44, o);
    const rx = t / 2 + 40;
    oval(c, rx + 4, 50, rx + 4, 48, 0, bg);
    stroke(c, fg, 6, () => c.ellipse(rx + 4, 50, rx - 6, 40, 0, 0, TAU));
    word(c, 'Förgasarn', rx + 4 - t / 2, 44, fg, o);
    return 2 * rx + 8;
  },
  // Stroker crank — the crank makers' engineering stickers; a stroke measured between two stops.
  Slaglängden: (c, { fg, bg = '#1d5fa8' }) =>
    badge(c, rounded(8), bg, (c) => {
      for (const y of [12, 88]) line(c, fg, 6, [26, y, 74, y]);
      line(c, fg, 7, [50, 22, 50, 78]);
      poly(c, fg, [36, 34, 50, 18, 64, 34]);
      poly(c, fg, [36, 66, 50, 82, 64, 66]);
    }, 'Slaglängden', 50, fg, { slant: SL }),
  // Ported heads — the British engine builder's wide geometric capitals; three ports curving through the head.
  Kanalverket: (c, { fg, bg = '#e8902a' }) =>
    badge(c, rounded(4), bg, (c) => {
      for (const r of [30, 48, 66]) stroke(c, fg, 9, () => c.arc(12, 92, r, -Math.PI / 2, 0));
    }, 'KANALVERKET', 44, fg, { face: GEO, weight: 700, sx: 1.15 }),
  // Welded diff — the Swedish welding maker's yellow and black; a weld's spark.
  Svetsarn: (c, { fg, bg = '#f2d22e' }) =>
    badge(c, rounded(4), bg, (c) => {
      poly(c, fg, [50, 6, 58, 42, 94, 50, 58, 58, 50, 94, 42, 58, 6, 50, 42, 42]);
      for (const [x, y] of [[78, 20], [84, 32], [22, 80]]) disc(c, x, y, 4, fg);
    }, 'SVETSARN', 50, fg),
  // Hydraulic handbrake — the British and American hydraulics makers' plates; a drop of brake fluid.
  Hydrex: (c, { fg, bg = '#1d5fa8' }) =>
    badge(c, rounded(8), bg, (c) =>
      fill(c, fg, () => (c.moveTo(50, 8), c.quadraticCurveTo(24, 46, 24, 62), c.arc(50, 62, 26, Math.PI, 0, true), c.quadraticCurveTo(76, 46, 50, 8))),
    'HYDREX', 52, fg, { slant: SL }),
  // Quick steering rack — the Italian steering-wheel maker's black, white and red; a wheel with its top mark.
  Styrbolaget: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      ring(c, 50, 50, 36, 10, fg);
      line(c, fg, 8, [14, 52, 86, 52]);
      line(c, fg, 8, [50, 52, 50, 86]);
      disc(c, 50, 52, 12, fg);
      box(c, 45, 9, 10, 10, 1, '#d0141c');
    }, 'Styrbolaget', 50, fg, { slant: SL }),
  // Lightweight body — the composite makers' red italic; a feather.
  Lättkaross: (c, { fg }) => {
    line(c, fg, 5, [10, 94, 30, 70]);
    oval(c, 56, 40, 42, 17, -0.88, fg);
    return word(c, 'Lättkaross', 100, 58, fg, { slant: SL });
  },
  // Light rims — the Italian wheel makers' black on white; a five-spoke rim.
  Fälgverket: (c, { fg, bg = '#ffffff' }) =>
    badge(c, rounded(8), bg, (c) => {
      ring(c, 50, 50, 37, 8, fg);
      for (let i = 0; i < 5; i++) {
        const a = (i * TAU) / 5 - Math.PI / 2;
        line(c, fg, 10, [50, 50, 50 + 34 * Math.cos(a), 50 + 34 * Math.sin(a)]);
      }
      disc(c, 50, 50, 12, fg);
      disc(c, 50, 50, 5, bg);
    }, 'Fälgverket', 50, fg),
  // Light bar — the French lamp maker's yellow on black; a rally lamp with its cover's cross.
  Nattljus: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      disc(c, 50, 50, 40, fg);
      ring(c, 50, 50, 33, 4, bg);
      line(c, bg, 7, [30, 30, 70, 70]);
      line(c, bg, 7, [70, 30, 30, 70]);
    }, 'NATTLJUS', 50, fg, { slant: SL }),
  // Wings — the aero makers' plain stickers; wind curling off a wing.
  Medvind: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      stroke(c, fg, 7, () => (c.moveTo(8, 30), c.lineTo(62, 30), c.arc(62, 18, 12, Math.PI / 2, -Math.PI, true)));
      line(c, fg, 7, [20, 52, 88, 52]);
      stroke(c, fg, 7, () => (c.moveTo(8, 74), c.lineTo(56, 74), c.arc(56, 84, 10, -Math.PI / 2, Math.PI, false)));
    }, 'Medvind', 54, fg, { slant: SL }),
  // Brake bias valve — the hydraulics makers' adjusters; a balance.
  Balansen: (c, { fg, bg = '#e8902a' }) =>
    badge(c, rounded(8), bg, (c) => {
      poly(c, fg, [50, 24, 66, 90, 34, 90]);
      line(c, fg, 6, [10, 24, 90, 24]);
      for (const x of [18, 82]) {
        line(c, fg, 3, [x, 24, x - 12, 56]);
        line(c, fg, 3, [x, 24, x + 12, 56]);
        fill(c, fg, () => c.arc(x, 56, 14, 0, Math.PI));
      }
    }, 'Balansen', 54, fg),
  // Polycarbonate windows — the plastics makers' pale blue; a window with its glint.
  Plastlaget: (c, { fg, bg = '#7fd0e8' }) =>
    badge(c, rounded(10), bg, (c) => {
      stroke(c, fg, 7, () => c.roundRect(12, 14, 76, 72, 10));
      line(c, '#ffffff', 7, [30, 64, 54, 34]);
      line(c, '#ffffff', 7, [46, 70, 64, 48]);
    }, 'Plastlaget', 50, fg),
  // Sump guard — the guard makers' tough black stickers; a shield with a panel beater's hammer.
  Plåtslagarn: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      fill(c, fg, () => (pts(c, [14, 8, 86, 8, 86, 46]), c.quadraticCurveTo(86, 80, 50, 94), c.quadraticCurveTo(14, 80, 14, 46), c.closePath()));
      box(c, 46, 36, 8, 46, 2, bg);
      box(c, 28, 22, 44, 16, 3, bg);
    }, 'Plåtslagarn', 50, fg, { slant: SL }),
  // Strong rims — the gravel-wheel makers' green and white; a steel wheel with its round holes.
  Stålhjulet: (c, { fg, bg = '#2f7d4f' }) =>
    badge(c, rounded(8), bg, (c) => {
      disc(c, 50, 50, 40, fg);
      ring(c, 50, 50, 33, 3, bg);
      for (let i = 0; i < 6; i++) disc(c, 50 + 21 * Math.cos((i * TAU) / 6), 50 + 21 * Math.sin((i * TAU) / 6), 6, bg);
      disc(c, 50, 50, 8, bg);
    }, 'Stålhjulet', 50, fg),
  // Engine computer — the Australian ECU makers' technical lettering; a chip with its pins.
  Chipkungen: (c, { fg, bg = '#6a2fa0' }) =>
    badge(c, rounded(6), bg, (c) => {
      for (let i = 0; i < 4; i++) {
        const p = 30 + i * 13;
        line(c, fg, 5, [p, 8, p, 92]);
        line(c, fg, 5, [8, p, 92, p]);
      }
      box(c, 22, 22, 56, 56, 6, fg);
      box(c, 34, 34, 32, 32, 3, bg);
    }, 'CHIPKUNGEN', 46, fg, { face: MONO, weight: 700 }),
  // Intake — the Italian filter maker's red on white; a velocity stack.
  INSUGEN: (c, { fg, bg = '#ffffff' }) =>
    badge(c, rounded(8), bg, (c) =>
      fill(c, fg, () => (c.moveTo(8, 10), c.quadraticCurveTo(40, 12, 40, 56), pts(c, [40, 90, 60, 90, 60, 56]), c.quadraticCurveTo(60, 12, 92, 10), c.closePath())),
    'INSUGEN', 52, fg, { slant: SL }),
  // Exhaust (class 2) — the Austrian exhaust maker's condensed capitals; twin tailpipes.
  DÅNA: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      for (const x of [30, 70]) {
        ring(c, x, 52, 18, 8, fg);
        disc(c, x, 52, 6, fg);
      }
    }, 'DÅNA', 56, fg, { face: IMPACT, weight: 400, sx: 1.4, y: 54 }),
  // Downpipe — the British exhaust makers' stickers; a pipe turning down.
  Nedåt: (c, { fg, bg = '#2f7d4f' }) =>
    badge(c, rounded(8), bg, (c) => {
      stroke(c, fg, 12, () => (c.moveTo(10, 22), c.lineTo(42, 22), c.arc(42, 46, 24, -Math.PI / 2, 0), c.lineTo(66, 62)));
      poly(c, fg, [48, 62, 84, 62, 66, 90]);
    }, 'Nedåt', 54, fg, { slant: SL }),
  // Dog box — the Dutch and French gearbox makers' black plates; the dogs' square teeth.
  KLOTEK: (c, { fg, bg = '#1b1b1b' }) => {
    const t = wordW(c, 'KLOTEK', 46, { sx: 1.2 });
    const w = 28 + t + 28;
    box(c, 0, 0, w, 100, 6, bg);
    word(c, 'KLOTEK', 28, 46, fg, { sx: 1.2, y: 40 });
    const teeth: number[] = [];
    for (let x = 28, i = 0; x < 28 + t; x += 16, i++) teeth.push(x, i % 2 ? 76 : 86, x + 16, i % 2 ? 76 : 86);
    line(c, fg, 6, teeth);
    return w;
  },
  // Plate diff — the Japanese clutch-diff makers' blue; a stack of clutch plates.
  Lamellab: (c, { fg }) => {
    for (let i = 0; i < 7; i++) box(c, 8 + i * 12, i % 2 ? 22 : 12, 7, i % 2 ? 56 : 76, 2, fg);
    return word(c, 'Lamellab', 104, 56, fg, { slant: SL });
  },
  // Calipers — the racing-brake makers' red; a four-piston caliper over its disc.
  FYROK: (c, { fg, bg = '#d0141c' }) =>
    badge(c, rounded(6), bg, (c) => {
      ring(c, 40, 50, 33, 6, fg);
      disc(c, 40, 50, 10, fg);
      box(c, 60, 14, 30, 72, 12, fg);
      for (const [x, y] of [[69, 30], [81, 30], [69, 70], [81, 70]]) disc(c, x, y, 4.5, bg);
    }, 'FYROK', 54, fg, { slant: SL }),
  // Coilovers — the Dutch rally-damper makers' black on white; a spiral.
  SPIRALEN: (c, { fg, bg = '#ffffff' }) =>
    badge(c, rounded(8), bg, (c) => stroke(c, fg, 7, () => {
      for (let a = 0; a < 3 * TAU; a += 0.1) c.lineTo(50 + 2 * a * Math.cos(a), 50 + 2 * a * Math.sin(a));
    }), 'SPIRALEN', 50, fg),
  // Gravel slicks — the French and American tyre makers' racing stickers; a tyre with its tread blocks.
  STENGREPP: (c, { fg, bg = '#2f7d4f' }) =>
    badge(c, slanted, bg, (c) => {
      disc(c, 52, 50, 40, fg);
      for (let i = 0; i < 14; i++) {
        c.save();
        c.translate(52, 50);
        c.rotate((i * TAU) / 14);
        box(c, -3, -41, 6, 9, 0, bg);
        c.restore();
      }
      disc(c, 52, 50, 18, bg);
      disc(c, 52, 50, 9, fg);
    }, 'STENGREPP', 48, fg, { slant: SL }),
  // Launch control — the motorsport-electronics makers' stickers; the chequered flag.
  Startlinjen: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) box(c, 10 + i * 20, 20 + j * 20, 20, 20, 0, fg);
      stroke(c, fg, 3, () => c.rect(10, 20, 80, 60));
    }, 'Startlinjen', 50, fg, { slant: SL }),
  // Individual throttles — the British throttle-body maker's stickers; a butterfly in its bore.
  Spjällgruppen: (c, { fg, bg = '#2f7d4f' }) =>
    badge(c, rounded(8), bg, (c) => {
      ring(c, 50, 50, 36, 8, fg);
      oval(c, 50, 50, 32, 7, -Math.PI / 4, fg);
      disc(c, 50, 50, 7, fg);
    }, 'Spjällgruppen', 48, fg),
  // Boost — the Japanese tuners' boost gauges; a gauge with its needle in the red.
  TRYCKET: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      stroke(c, fg, 8, () => c.arc(50, 66, 38, Math.PI, 1.75 * Math.PI));
      stroke(c, '#d0141c', 8, () => c.arc(50, 66, 38, 1.75 * Math.PI, 2 * Math.PI));
      line(c, fg, 6, [50, 66, 78, 40]);
      disc(c, 50, 66, 8, fg);
    }, 'TRYCKET', 50, fg, { slant: SL }),
  // Anti-lag — the bang it makes.
  Smällen: (c, { fg, bg = '#d0141c' }) =>
    badge(c, octagon, bg, (c) => {
      const star: number[] = [];
      for (let i = 0; i < 24; i++) star.push(52 + (i % 2 ? 22 : 44) * Math.cos((i * TAU) / 24), 50 + (i % 2 ? 22 : 44) * Math.sin((i * TAU) / 24));
      poly(c, '#f2d22e', star);
      disc(c, 52, 50, 14, fg);
    }, 'SMÄLLEN', 50, fg, { face: IMPACT, weight: 400, sx: 1.2, slant: SL }),
  // Centre diff — the transmission makers' stickers; a target on its middle.
  Mittpunkt: (c, { fg, bg = '#e8902a' }) =>
    badge(c, rounded(8), bg, (c) => {
      ring(c, 50, 50, 34, 7, fg);
      ring(c, 50, 50, 18, 7, fg);
      disc(c, 50, 50, 5, fg);
      line(c, fg, 4, [50, 6, 50, 94]);
      line(c, fg, 4, [6, 50, 94, 50]);
    }, 'Mittpunkt', 52, fg),
  // Race cams — the cam grinders' blue on white; a cam lobe.
  Nockgruppen: (c, { fg, bg = '#ffffff' }) =>
    badge(c, rounded(8), bg, (c) => {
      // Leaning, so it reads as a lobe turning on its shaft rather than a drop.
      c.translate(50, 50);
      c.rotate(0.7);
      disc(c, 0, 12, 32, fg);
      disc(c, 0, -26, 13, fg);
      poly(c, fg, [-31, 6, 31, 6, 13, -28, -13, -28]);
      disc(c, 0, 12, 11, bg);
      box(c, -3, -4, 6, 8, 0, bg);
    }, 'Nockgruppen', 50, fg, { slant: SL }),
  // Light turbo — the American turbo maker's stickers; a compressor wheel.
  Snurran: (c, { fg, bg = '#6a2fa0' }) =>
    badge(c, rounded(8), bg, (c) => {
      disc(c, 50, 50, 40, fg);
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        stroke(c, bg, 5, () => (c.moveTo(50 + 12 * Math.cos(a), 50 + 12 * Math.sin(a)), c.quadraticCurveTo(50 + 30 * Math.cos(a + 0.2), 50 + 30 * Math.sin(a + 0.2), 50 + 38 * Math.cos(a + 0.9), 50 + 38 * Math.sin(a + 0.9))));
      }
      disc(c, 50, 50, 9, bg);
    }, 'Snurran', 54, fg, { slant: SL }),
  // Boxer headers — the British works team's blue and yellow; two pistons boxing each other.
  Boxerverket: (c, { fg, bg = '#1d5fa8' }) =>
    badge(c, rounded(8), bg, (c) => {
      const y = '#f2d22e';
      box(c, 16, 32, 26, 36, [3, 10, 10, 3], y);
      box(c, 58, 32, 26, 36, [10, 3, 3, 10], y);
      line(c, fg, 7, [4, 50, 16, 50]);
      line(c, fg, 7, [84, 50, 96, 50]);
    }, 'Boxerverket', 50, fg, { slant: SL }),
  // Short final drive — the gear cutters' stickers; one cog.
  Kuggen: (c, { fg, bg = '#f2d22e' }) => badge(c, rounded(10), bg, (c) => gear(c, 50, 50, 42, 12, fg, bg, 0.4), 'Kuggen', 56, fg),
  // Sequential gearbox — the French gearbox maker's stickers; the shift slot with its plus and minus.
  SEKVENS: (c, { fg, bg = '#1b1b1b' }) =>
    badge(c, rounded(6), bg, (c) => {
      box(c, 44, 10, 12, 80, 6, fg);
      disc(c, 50, 50, 14, '#d0141c');
      line(c, fg, 5, [16, 20, 32, 20]);
      line(c, fg, 5, [24, 12, 24, 28]);
      line(c, fg, 5, [16, 80, 32, 80]);
    }, 'SEKVENS', 50, fg, { sx: 1.15 }),
  // Valve springs — the valve-train makers' red script on white; a spring under the name.
  Fjäderhuset: (c, { fg, bg = '#ffffff' }) => {
    const o = { face: SERIF, weight: 700, slant: SL };
    const t = wordW(c, 'Fjäderhuset', 46, o);
    const w = 26 + t + 26;
    box(c, 0, 0, w, 100, 8, bg);
    word(c, 'Fjäderhuset', 26, 46, fg, { ...o, y: 40 });
    const zig: number[] = [];
    for (let x = 26, i = 0; x <= 26 + t; x += 12, i++) zig.push(x, i % 2 ? 76 : 88);
    line(c, fg, 4, zig);
    return w;
  },
};

/** The board sponsors (src/render/sponsorSigns.ts), four of them also the works liveries' title sponsors. */
const BOARD_LOGOS: Record<string, Logo> = {
  // The team — the Swedish car maker's spaced serif capitals and round emblem; a millstone. Only its own two colours,
  // so the workshop's gables can paint it grey on white.
  'Kvarn Motorsport': (c, { layout, fg, bg = '#1d3f7a' }) => {
    const millstone = () => {
      ring(c, 50, 50, 36, 9, fg);
      disc(c, 50, 50, 8, fg);
      for (let i = 0; i < 6; i++) {
        const a = (i * TAU) / 6;
        stroke(c, fg, 5, () => (c.moveTo(50 + 12 * Math.cos(a), 50 + 12 * Math.sin(a)), c.quadraticCurveTo(50 + 26 * Math.cos(a + 0.3), 50 + 26 * Math.sin(a + 0.3), 50 + 30 * Math.cos(a + 0.7), 50 + 30 * Math.sin(a + 0.7))));
      }
    };
    if (layout) return layout(millstone, kvarn);
    /** KVARN `cap` high from (x, y), a rule under it and MOTORSPORT as wide under that. */
    const name = (x: number, y: number, cap: number) => {
      const t = markWidth(kvarn, cap);
      teamMark(c, kvarn, x, y, cap, fg);
      box(c, x, y + cap * 0.67, t, cap / 16, 0, fg);
      word(c, 'MOTORSPORT', x, cap * 0.27, fg, { sx: t / wordW(c, 'MOTORSPORT', cap * 0.27), y: y + cap * 0.96 });
    };
    if (stacked) {
      const w = markWidth(kvarn, 22) + 40;
      box(c, 0, 0, w, 100, 6, bg);
      inset(c, w / 2 - 30, 2, 0.6, millstone);
      name(20, 72, 22);
      return w;
    }
    const w = 130 + markWidth(kvarn, 48) + 30;
    box(c, 0, 0, w, 100, 6, bg);
    inset(c, 10, 0, 1, millstone);
    name(130, 40, 48);
    return w;
  },
  // A turbo maker — the eighties' "turbo" lettering, cut through by speed stripes.
  TURBOLAGET: (c, { fg, bg = '#d0141c' }) => {
    const o = { slant: 0.3, sx: 1.1 };
    // Stacked: TURBO over LAGET, each cut by its own stripes.
    const lines = stacked ? (['TURBO', 'LAGET'] as const) : (['TURBOLAGET'] as const);
    const cap = stacked ? 34 : 60;
    const t = Math.max(...lines.map((l) => wordW(c, l, cap, o)));
    const w = 30 + t + 30;
    box(c, 0, 0, w, 100, 4, bg);
    lines.forEach((l, i) => {
      const y = stacked ? 22 + i * 44 : 50;
      word(c, l, 30, cap, fg, { ...o, y });
      for (const f of [0.1, 0.28]) box(c, 0, y + f * cap, w, cap / 12, 0, bg);
    });
    for (const y of [91, 96]) box(c, 30, y, t, 2.5, 0, '#f2d22e');
    return w;
  },
  // A car dealer — the red wordmark on cream; a sprig of heather.
  'Ljungby Bil': (c, { layout, fg, bg = '#f2f2ee' }) => {
    const sprig = () => {
      box(c, 5, 10, 90, 80, 15, fg);
      c.save();
      c.translate(50, 50);
      c.rotate(Math.PI / 5);
      // Paired leaves taper towards the bud, sharing a single stem.
      line(c, bg, 4, [0, 34, 0, -21]);
      fill(c, bg, () => {
        c.moveTo(0, -15);
        c.quadraticCurveTo(-11, -25, 0, -37);
        c.quadraticCurveTo(11, -25, 0, -15);
      });
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const y = 22 - i * 14;
          const x = side * (21 - i * 2);
          fill(c, bg, () => {
            c.moveTo(0, y);
            c.quadraticCurveTo(x * 0.9, y, x, y - 16);
            c.quadraticCurveTo(x * 0.2, y - 15, 0, y);
          });
        }
      }
      c.restore();
    };
    if (layout) return layout(sprig, ljung);
    /** "BIL" reversed out of a box `h` high from (x, y). */
    const bilWidth = (h: number) => wordW(c, 'BIL', h * 0.65) + h * 0.54;
    const bil = (x: number, y: number, h: number) => {
      box(c, x, y, bilWidth(h), h, h * 0.12, fg);
      word(c, 'BIL', x + h * 0.27, h * 0.65, bg, { y: y + h / 2 });
    };
    if (stacked) {
      const t = markWidth(ljung, 22);
      const w = t + 40;
      box(c, 0, 0, w, 100, 6, bg);
      inset(c, w / 2 - 25, 0, 0.5, sprig);
      teamMark(c, ljung, 20, 62, 22, fg);
      bil(w / 2 - bilWidth(18) / 2, 78, 18);
      return w;
    }
    const t = markWidth(ljung, 56);
    const w = 120 + t + 18 + bilWidth(52) + 26;
    box(c, 0, 0, w, 100, 6, bg);
    inset(c, 10, 0, 1, sprig);
    teamMark(c, ljung, 120, 50, 56, fg);
    bil(120 + t + 18, 24, 52);
    return w;
  },
  // A car maker's sport arm — the French maker's beast in a shield and its tricolour; a raven.
  'Corbeau Sport': (c, { layout, fg, bg = '#1d3f7a' }) => {
    const shield = () => {
      fill(c, fg, () => (pts(c, [12, 8, 88, 8, 88, 50]), c.quadraticCurveTo(88, 82, 50, 96), c.quadraticCurveTo(12, 82, 12, 50), c.closePath()));
      // Keep a continuous border around the hooked bill and the neck feathers.
      fill(c, bg, () => {
        c.moveTo(21, 48);
        c.quadraticCurveTo(21, 36, 39, 32);
        c.bezierCurveTo(49, 15, 74, 20, 74, 41);
        c.quadraticCurveTo(73, 54, 77, 61);
        pts(c, [65, 56, 68, 71, 56, 64, 51, 82, 39, 73, 47, 54, 35, 57, 43, 46, 31, 43]);
        c.quadraticCurveTo(24, 42, 21, 48);
      });
      poly(c, fg, [43, 34, 60, 31, 51, 39]);
    };
    if (layout) return layout(shield, corbeau);
    /** CORBEAU `cap` high from (x, y), with the tricolour and SPORT under it. */
    const name = (x: number, y: number, cap: number) => {
      teamMark(c, corbeau, x, y, cap, fg);
      const k = cap / 44;
      for (const [i, col] of ['#1d5fa8', '#ffffff', '#d0141c'].entries()) box(c, x + i * 22 * k, y + 32 * k, 20 * k, 14 * k, 0, col);
      word(c, 'SPORT', x + 76 * k, 18 * k, fg, { slant: SL, y: y + 39 * k });
    };
    if (stacked) {
      const w = markWidth(corbeau, 18) + 40;
      box(c, 0, 0, w, 100, 6, bg);
      inset(c, w / 2 - 30, 2, 0.6, shield);
      name(20, 72, 18);
      return w;
    }
    const w = 120 + markWidth(corbeau, 44) + 30;
    box(c, 0, 0, w, 100, 6, bg);
    inset(c, 4, 0, 1, shield);
    name(120, 38, 44);
    return w;
  },
  // A battery maker — the clean geometric capitals of new energy; a bolt in a ring.
  NORDVOLT: (c, { fg, bg = '#1d3f7a' }) =>
    badge(c, rounded(8), bg, (c) => {
      ring(c, 50, 50, 38, 6, fg);
      poly(c, '#f2d22e', [56, 12, 28, 56, 48, 56, 42, 88, 72, 42, 52, 42]);
    }, 'NORDVOLT', 46, fg, { face: GEO, weight: 700, sx: 1.2 }),
  // An oil company — the Nordic fuel chains' blue sign with a red band; a drop under the pole star.
  Nordolja: (c, { fg, bg = '#1b2f6e' }) => {
    const w = badge(c, rounded(10), bg, (c) => {
      fill(c, '#d0141c', () => (c.moveTo(50, 22), c.quadraticCurveTo(26, 56, 26, 66), c.arc(50, 66, 24, Math.PI, 0, true), c.quadraticCurveTo(74, 56, 50, 22)));
      poly(c, fg, [50, 2, 54, 12, 64, 14, 54, 17, 50, 28, 46, 17, 36, 14, 46, 12]);
    }, 'Nordolja', 52, fg, { slant: SL });
    if (!stacked) box(c, 120, 82, w - 146, 6, 3, '#d0141c');
    return w;
  },
  // A gas supplier — the Swedish industrial-gas maker's blue; a fir tree with a flame for its top.
  SKOGSGAS: (c, { fg, bg = '#1d5fa8' }) =>
    badge(c, rounded(6), bg, (c) => {
      for (const [y, hw] of [[46, 22], [64, 30], [82, 38]]) poly(c, fg, [50, y - 26, 50 + hw, y, 50 - hw, y]);
      box(c, 45, 82, 10, 12, 0, fg);
      fill(c, '#f2a21b', () => (c.moveTo(50, 2), c.quadraticCurveTo(62, 14, 56, 24), c.lineTo(44, 24), c.quadraticCurveTo(40, 12, 50, 2)));
    }, 'SKOGSGAS', 50, fg, { sx: 1.1 }),
  // A Japanese oil — the British oil maker's green and red on white; a star (hoshi) over a red sweep.
  'HOSHI OIL': (c, { fg, bg = '#ffffff' }) => {
    const star: number[] = [];
    for (let i = 0; i < 10; i++) star.push(50 + (i % 2 ? 16 : 40) * Math.sin((i * TAU) / 10), 46 - (i % 2 ? 16 : 40) * Math.cos((i * TAU) / 10));
    const w = badge(c, rounded(10), bg, (c) => {
      poly(c, fg, star);
      stroke(c, '#e0202a', 8, () => (c.moveTo(6, 90), c.quadraticCurveTo(50, 70, 96, 84)));
    }, stacked ? 'HOSHI OIL' : 'HOSHI', 50, fg, { slant: SL, y: 38 });
    if (!stacked) word(c, 'OIL', w - 26 - wordW(c, 'OIL', 20, { slant: SL }), 20, '#e0202a', { slant: SL, y: 82 });
    return w;
  },
  // An Italian aperitivo — the vermouth maker's red ball and the navy bar that carries its name.
  ROSSETTO: (c, { fg, bg = '#ffffff' }) => {
    if (stacked) {
      // The ball in the middle, the bar right across it.
      const t = wordW(c, 'ROSSETTO', 18, { sx: 1.25 });
      const w = t + 44;
      box(c, 0, 0, w, 100, 6, bg);
      disc(c, w / 2, 50, 46, '#d8262f');
      box(c, 8, 38, w - 16, 24, 12, fg);
      word(c, 'ROSSETTO', 22, 18, bg, { sx: 1.25 });
      box(c, 8, 66, w - 16, 3, 1.5, '#3fa6dc');
      return w;
    }
    const t = wordW(c, 'ROSSETTO', 34, { sx: 1.25 });
    const w = 50 + t + 60;
    box(c, 0, 0, w, 100, 6, bg);
    disc(c, 54, 50, 44, '#d8262f');
    box(c, 30, 32, w - 44, 36, [0, 18, 18, 0], fg);
    word(c, 'ROSSETTO', 50, 34, bg, { sx: 1.25 });
    box(c, 30, 74, w - 44, 4, 2, '#3fa6dc');
    return w;
  },
  // A German mine — the German makers' plain sans on red; the miners' crossed hammer and pick.
  Bergwerk: (c, { fg, bg = '#d0141c' }) =>
    badge(c, rounded(6), bg, (c) => {
      for (const d of [1, -1]) {
        c.save();
        c.translate(50, 50);
        c.rotate((d * Math.PI) / 4);
        box(c, -4, -34, 8, 76, 2, fg);
        box(c, -20, -42, 40, 16, d > 0 ? 3 : [3, 3, 10, 10], fg);
        c.restore();
      }
    }, 'Bergwerk', 54, fg, { face: GEO, weight: 700 }),
  // A fuel star — the American oil company's star in a circle, here blue on gold.
  STJÄRNAN: (c, { fg, bg = '#f0c419' }) => {
    const star: number[] = [];
    for (let i = 0; i < 10; i++) star.push(50 + (i % 2 ? 14 : 34) * Math.sin((i * TAU) / 10), 52 - (i % 2 ? 14 : 34) * Math.cos((i * TAU) / 10));
    return badge(c, rounded(6), bg, (c) => {
      disc(c, 50, 50, 44, fg);
      disc(c, 50, 50, 38, '#ffffff');
      poly(c, fg, star);
    }, 'STJÄRNAN', 52, fg, { face: IMPACT, weight: 400, sx: 1.3, y: 54 });
  },
  // A French oil company — heavy capitals on red beside a drop of oil.
  CARBONNE: (c, { fg, bg = '#d8262f' }) =>
    badge(c, rounded(6), bg, (c) => {
      disc(c, 50, 60, 24, fg);
      poly(c, fg, [50, 12, 71, 48, 29, 48]);
    }, 'CARBONNE', 52, fg, { face: IMPACT, weight: 400, sx: 1.25, y: 54 }),
};

/**
 * A works team's sign: its emblem (drawn in a 100 × 100 box) and the maker's name over the team's word, spread as wide.
 * Only the team's two colours, so the service tent's gables can paint it grey on white.
 */
function team(c: C, { layout, fg, bg = '#ffffff' }: LogoSpec, emblem: () => void, name: keyof typeof signatures, sub: string, slant = 0) {
  if (layout) return layout(emblem, signatures[name]);
  // Leave room for the signature's descending y above the team line.
  const cap = name === 'HENRY' ? 42 : 46;
  const t = markWidth(signatures[name], cap);
  const w = 124 + t + 30;
  box(c, 0, 0, w, 100, 6, bg);
  inset(c, 10, 0, 1, emblem);
  teamMark(c, signatures[name], 124, name === 'HENRY' ? 33 : 38, cap, fg);
  const sx = Math.min(1.8, (t - slant * 16) / wordW(c, sub, 16));
  word(c, sub, 124, 16, fg, { slant, sx, y: 80 });
  return w;
}

/** The works teams whose name the service tent carries (src/render/workshop.ts), besides Kvarn's, Ljungby's and Corbeau's. */
const TEAM_LOGOS: Record<string, Logo> = {
  // The American maker's oval round its name; here round a serif H.
  'Henry Motorsport': (c, sp) =>
    team(c, sp, () => {
      stroke(c, sp.fg, 6, () => c.ellipse(50, 50, 44, 30, 0, 0, TAU));
      word(c, 'H', 50 - wordW(c, 'H', 34, { face: SERIF, weight: 700, slant: SL }) / 2, 34, sp.fg, { face: SERIF, weight: 700, slant: SL });
    }, 'HENRY', 'MOTORSPORT', SL),
  // The Japanese maker's blue and gold; the sky (sora), a crescent moon and a star.
  'Sora World Rally Team': (c, sp) =>
    team(c, sp, () => {
      fill(c, sp.fg, () => {
        c.moveTo(65, 10);
        c.bezierCurveTo(-3, -9, -17, 100, 57, 91);
        c.quadraticCurveTo(84, 87, 94, 58);
        c.bezierCurveTo(49, 96, 7, 27, 65, 10);
      });
      poly(c, sp.fg, [70, 13, 75, 32, 94, 37, 75, 42, 70, 61, 65, 42, 46, 37, 65, 32]);
    }, 'SORA', 'WORLD RALLY TEAM'),
  // The Japanese maker's European works team; its star (hoshi) in a ring.
  'Hoshi Team Europe': (c, sp) =>
    team(c, sp, () => {
      ring(c, 50, 50, 40, 7, sp.fg);
      const star: number[] = [];
      for (let i = 0; i < 10; i++) star.push(50 + (i % 2 ? 11 : 28) * Math.sin((i * TAU) / 10), 53 - (i % 2 ? 11 : 28) * Math.cos((i * TAU) / 10));
      poly(c, sp.fg, star);
    }, 'HOSHI', 'TEAM EUROPE', SL),
  // The Italian maker's racing department; a fox's (volpe) head for its emblem.
  'Volpe Squadra Corse': (c, sp) =>
    team(c, sp, () => {
      poly(c, sp.fg, [12, 10, 38, 32, 62, 32, 88, 10, 84, 50, 50, 92, 16, 50]);
      for (const d of [-1, 1]) oval(c, 50 + d * 16, 52, 7, 3.5, d * 0.5, sp.bg!);
      poly(c, sp.bg!, [22, 26, 33, 35, 23, 40]);
      poly(c, sp.bg!, [78, 26, 67, 35, 77, 40]);
    }, 'VOLPE', 'SQUADRA CORSE'),
  // The German maker's racing arm in silver and black; the mountain pass it is named after.
  'Brenner Rennsport': (c, sp) =>
    team(c, sp, () => {
      poly(c, sp.fg, [3, 83, 33, 29, 47, 53, 67, 15, 98, 83, 84, 83, 66, 43, 45, 83, 30, 83, 40, 65, 33, 53, 17, 83]);
    }, 'BRENNER', 'RENNSPORT'),
  // The Japanese maker's rally arm, red on black; a storm (arashi) as the thunder drum's three commas.
  'Arashi Rally Team': (c, sp) =>
    team(c, sp, () => {
      for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3;
        disc(c, 50 + 18 * Math.cos(a), 50 + 18 * Math.sin(a), 15, sp.fg);
        const tail: number[] = [];
        for (let k = 0; k <= 16; k++) tail.push(50 + 33 * Math.cos(a + (k / 16) * 2), 50 + 33 * Math.sin(a + (k / 16) * 2));
        for (let k = 16; k >= 0; k--) {
          const r = 33 - 30 * (1 - k / 16) ** 1.2;
          tail.push(50 + r * Math.cos(a + (k / 16) * 2), 50 + r * Math.sin(a + (k / 16) * 2));
        }
        poly(c, sp.fg, tail);
      }
    }, 'ARASHI', 'RALLY TEAM', SL),
  // The Japanese maker's racing tuner, red on white; the wind (kaze) in three curling lines.
  'Kaze Racing': (c, sp) =>
    team(c, sp, () => {
      for (const [y, l] of [[33, 66], [56, 90], [79, 58]] as const)
        stroke(c, sp.fg, 7, () => (c.moveTo(8, y), c.lineTo(l - 8, y), c.arc(l - 8, y - 8, 8, Math.PI / 2, -Math.PI / 2 - 0.6, true)));
    }, 'KAZE', 'RACING', SL),
  // The German maker's motorsport arm; its stripes, here in its one colour.
  'Bayern Motorsport': (c, sp) =>
    team(c, sp, () => {
      for (const x of [8, 32, 56]) {
        poly(c, sp.fg, [x + 18, 10, x + 36, 10, x + 19, 46, x + 1, 46]);
        poly(c, sp.fg, [x + 1, 54, x + 19, 54, x + 36, 90, x + 18, 90]);
      }
    }, 'BAYERN', 'MOTORSPORT'),
  // The Japanese maker's rally team; a wave (nami) breaking in a ring.
  'Nami Rally Team': (c, sp) =>
    team(c, sp, () => {
      ring(c, 50, 50, 40, 6, sp.fg);
      fill(c, sp.fg, () => (c.moveTo(14, 66), c.quadraticCurveTo(40, 64, 52, 40), c.quadraticCurveTo(64, 22, 80, 34), c.quadraticCurveTo(64, 34, 62, 50), c.quadraticCurveTo(68, 66, 86, 66), c.arc(50, 50, 40, 0.42, Math.PI - 0.42)));
    }, 'NAMI', 'RALLY TEAM'),
};

/** Whether the sponsor has a logo of its own rather than its name in plain lettering. */
export const hasLogo = (name: string) => name in LOGOS || name in BOARD_LOGOS || name in TEAM_LOGOS;

let probe: C | undefined;

/** Single-line maker signature, centred on the windscreen. Dimensions in millimetres. */
export function windscreenLogo(c: C, team: Sponsor, fg: string, bg: string, suffix?: string) {
  const logo = BOARD_LOGOS[team.name] ?? TEAM_LOGOS[team.name];
  const layout: MakerLayout = (emblem, mark) => {
    // Leave room for the tail of Henry's handwritten y.
    const script = mark === signatures.HENRY;
    const cap = script ? 78 : 92;
    const end = 158 + markWidth(mark, cap);
    const width = end + (suffix ? 64 + wordW(c, suffix, 60) : 0);
    const fit = Math.min(1, 1000 / width);
    c.scale(fit, fit);
    c.translate(-width / 2, 0);
    inset(c, 0, -66, 1.32, emblem);
    teamMark(c, mark, 158, script ? -10 : 0, cap, fg);
    if (suffix) {
      c.fillStyle = fg;
      c.fillRect(end + 30, -40, 4, 80);
      word(c, suffix, end + 64, 60, fg, { y: 0 });
    }
    return width;
  };
  if (logo) logo(c, { ...team, fg, bg, layout });
  else drawLogo(c, { ...team, fg, bg }, 1000, 120);
}

/** The car `name` (the maker first) as its maker would sign it, in white and yellow on nothing; `team` is the maker's works team. */
export function nameplate(team: Sponsor, name: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  const logo = BOARD_LOGOS[team.name] ?? TEAM_LOGOS[team.name] ?? plain;
  const model = name.slice(name.indexOf(' ') + 1);
  const sp: LogoSpec = {
    ...team, fg: '#ffffff', bg: '#15181b',
    layout: (emblem, mark) => signedModel(c, '#ffffff', model, emblem, mark),
  };
  const K = 4;
  canvas.width = Math.ceil(logo(c, sp) * K);
  // Room for what hangs below the last line.
  canvas.height = 104 * K;
  c.scale(K, K);
  logo(c, sp);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', name);
  return canvas;
}

/**
 * The sponsor's logo centred on (0, 0) of `c`, as large as fits in w × h pixels without stretching. With `stack`, its
 * stacked form where that comes out clearly larger, as on a poster.
 */
export function drawLogo(c: C, sp: Sponsor, w: number, h: number, stack = false) {
  const logo = LOGOS[sp.name] ?? BOARD_LOGOS[sp.name] ?? TEAM_LOGOS[sp.name] ?? plain;
  if (!probe) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    probe = canvas.getContext('2d')!;
  }
  // A first pass on a canvas of one pixel gives the width, in a row and stacked.
  const fit = (s: boolean) => {
    stacked = s;
    const lw = logo(probe!, sp);
    return { lw, k: Math.min(h / 100, w / lw) };
  };
  const row = fit(false);
  const tall = stack ? fit(true) : row;
  stacked = stack && tall.lw * tall.k ** 2 > 1.3 * row.lw * row.k ** 2;
  const { lw, k } = stacked ? tall : row;
  c.save();
  c.translate((-lw * k) / 2, -50 * k);
  c.scale(k, k);
  logo(c, sp);
  c.restore();
  stacked = false;
}
